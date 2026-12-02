var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { Injectable } from '@nestjs/common';
import { expressionBuilder, sql, } from 'kysely';
import { jsonArrayFrom } from 'kysely/helpers/postgres';
import { isEmpty, isUndefined, omitBy } from 'lodash-es';
import { InjectKysely } from 'nestjs-kysely';
import { JOBS_LIBRARY_PAGINATION_SIZE } from "../constants.js";
import { lockableProperties } from "../database.js";
import { Chunked, ChunkedArray, DummyValue, GenerateSql } from "../decorators.js";
import { isMetadataHidden } from "../dtos/auth.dto.js";
import { AssetFileType, AssetOrder, AssetOrderBy, AssetStatus, AssetType, AssetVisibility, CalendarHeatmapType, TimeBucketSize, } from "../enum.js";
import { albumStackBadge } from "../gallery/utils/album-stack-collapse.js";
import { projectedDuration } from "../gallery/utils/projected-duration.js";
import { stackHasSeveralLiveAssets } from "../gallery/utils/stack-badge.js";
import { withTimeBucketAssetFilters } from "../gallery/utils/time-bucket-filter.js";
import { anyUuid, asUuid, isStaleAssetForeignKeyConstraint, removeUndefinedKeys, truncatedDate, unnest, withDefaultVisibility, withEdits, withExif, withFaces, withFacesAndPeople, withFiles, withLibrary, withOwner, withSmartSearch, withTags, } from "../utils/database.js";
import { favoriteExistsFor } from "../utils/favorite.js";
import { ownedOrSharedWithViewer } from "../utils/shared-space-album-scope.js";
import { dateTruncUnitForTimeBucketSize } from "../utils/timeline-bucket.js";
const distinctLocked = (eb, columns) => sql `nullif(array(select distinct unnest(${eb.ref('asset_exif.lockedProperties')} || ${columns})), '{}')`;
export const getBoundingCircle = (bbox) => {
    const { west, south, east, north } = bbox;
    const eastUnwrapped = west <= east ? east : east + 360;
    const centerLongitude = (((west + eastUnwrapped) / 2 + 540) % 360) - 180;
    const centerLatitude = (south + north) / 2;
    const radius = sql `greatest(
    earth_distance(ll_to_earth_public(${centerLatitude}, ${centerLongitude}), ll_to_earth_public(${south}, ${west})),
    earth_distance(ll_to_earth_public(${centerLatitude}, ${centerLongitude}), ll_to_earth_public(${south}, ${east})),
    earth_distance(ll_to_earth_public(${centerLatitude}, ${centerLongitude}), ll_to_earth_public(${north}, ${west})),
    earth_distance(ll_to_earth_public(${centerLatitude}, ${centerLongitude}), ll_to_earth_public(${north}, ${east}))
  )`;
    return { centerLatitude, centerLongitude, radius };
};
export const withBoundingBox = (qb, bbox) => {
    const { west, south, east, north } = bbox;
    const withLatitude = qb.where('asset_exif.latitude', '>=', south).where('asset_exif.latitude', '<=', north);
    if (west <= east) {
        return withLatitude.where('asset_exif.longitude', '>=', west).where('asset_exif.longitude', '<=', east);
    }
    return withLatitude.where((eb) => eb.or([eb('asset_exif.longitude', '>=', west), eb('asset_exif.longitude', '<=', east)]));
};
let AssetRepository = class AssetRepository {
    db;
    constructor(db) {
        this.db = db;
    }
    async upsertExif({ exif, audio, video, keyframes, lockedPropertiesBehavior }) {
        let query = this.db;
        if (audio) {
            query = this.db.with('audio', (qb) => qb
                .insertInto('asset_audio')
                .values(audio)
                .onConflict((oc) => oc.column('assetId').doUpdateSet(({ ref }) => ({
                bitrate: ref('excluded.bitrate'),
                index: ref('excluded.index'),
                profile: ref('excluded.profile'),
                codecName: ref('excluded.codecName'),
            }))));
        }
        if (video) {
            query = query.with('video', (qb) => qb
                .insertInto('asset_video')
                .values(video)
                .onConflict((oc) => oc.column('assetId').doUpdateSet(({ ref }) => ({
                bitrate: ref('excluded.bitrate'),
                frameCount: ref('excluded.frameCount'),
                timeBase: ref('excluded.timeBase'),
                index: ref('excluded.index'),
                profile: ref('excluded.profile'),
                level: ref('excluded.level'),
                colorPrimaries: ref('excluded.colorPrimaries'),
                colorTransfer: ref('excluded.colorTransfer'),
                colorMatrix: ref('excluded.colorMatrix'),
                dvProfile: ref('excluded.dvProfile'),
                dvLevel: ref('excluded.dvLevel'),
                dvBlSignalCompatibilityId: ref('excluded.dvBlSignalCompatibilityId'),
                codecName: ref('excluded.codecName'),
                formatName: ref('excluded.formatName'),
                formatLongName: ref('excluded.formatLongName'),
                pixelFormat: ref('excluded.pixelFormat'),
            }))));
        }
        if (keyframes) {
            query = query.with('keyframe', (qb) => qb
                .insertInto('asset_keyframe')
                .values(keyframes)
                .onConflict((oc) => oc.column('assetId').doUpdateSet(({ ref }) => ({
                pts: ref('excluded.pts'),
                accDuration: ref('excluded.accDuration'),
                ownDuration: ref('excluded.ownDuration'),
                totalDuration: ref('excluded.totalDuration'),
                packetCount: ref('excluded.packetCount'),
                outputFrames: ref('excluded.outputFrames'),
            }))));
        }
        await query
            .insertInto('asset_exif')
            .values(exif)
            .onConflict((oc) => oc.column('assetId').doUpdateSet((eb) => {
            const updateLocked = (col) => eb.ref(`excluded.${col}`);
            const skipLocked = (col) => eb
                .case()
                .when(sql `${col}`, '=', eb.fn.any('asset_exif.lockedProperties'))
                .then(eb.ref(`asset_exif.${col}`))
                .else(eb.ref(`excluded.${col}`))
                .end();
            const ref = lockedPropertiesBehavior === 'skip' ? skipLocked : updateLocked;
            return {
                ...removeUndefinedKeys({
                    description: ref('description'),
                    exifImageWidth: ref('exifImageWidth'),
                    exifImageHeight: ref('exifImageHeight'),
                    fileSizeInByte: ref('fileSizeInByte'),
                    orientation: ref('orientation'),
                    dateTimeOriginal: ref('dateTimeOriginal'),
                    modifyDate: ref('modifyDate'),
                    timeZone: ref('timeZone'),
                    latitude: ref('latitude'),
                    longitude: ref('longitude'),
                    projectionType: ref('projectionType'),
                    city: ref('city'),
                    livePhotoCID: ref('livePhotoCID'),
                    autoStackId: ref('autoStackId'),
                    state: ref('state'),
                    country: ref('country'),
                    make: ref('make'),
                    model: ref('model'),
                    lensModel: ref('lensModel'),
                    fNumber: ref('fNumber'),
                    focalLength: ref('focalLength'),
                    iso: ref('iso'),
                    exposureTime: ref('exposureTime'),
                    profileDescription: ref('profileDescription'),
                    colorspace: ref('colorspace'),
                    bitsPerSample: ref('bitsPerSample'),
                    rating: ref('rating'),
                    fps: ref('fps'),
                    tags: ref('tags'),
                    lockedProperties: lockedPropertiesBehavior === 'append'
                        ? distinctLocked(eb, exif.lockedProperties ?? null)
                        : ref('lockedProperties'),
                }, exif),
            };
        }))
            .execute();
    }
    async updateAllExif(ids, options) {
        if (ids.length === 0) {
            return;
        }
        const lockedColumns = lockableProperties.filter((property) => property in options);
        await this.db
            .updateTable('asset_exif')
            .set((eb) => ({
            ...options,
            lockedProperties: distinctLocked(eb, lockedColumns),
        }))
            .where('assetId', 'in', ids)
            .execute();
    }
    updateDateTimeOriginal(ids, delta, timeZone) {
        return this.db
            .updateTable('asset_exif')
            .set((eb) => ({
            dateTimeOriginal: sql `"dateTimeOriginal" + ${(delta ?? 0) + ' minute'}::interval`,
            timeZone,
            lockedProperties: distinctLocked(eb, ['dateTimeOriginal', 'timeZone']),
        }))
            .where('assetId', 'in', ids)
            .returning(['assetId', 'dateTimeOriginal', 'timeZone'])
            .execute();
    }
    unlockProperties(assetId, properties) {
        return this.db
            .updateTable('asset_exif')
            .where('assetId', '=', assetId)
            .set((eb) => ({
            lockedProperties: sql `nullif(array(select distinct property from unnest(${eb.ref('asset_exif.lockedProperties')}) property where not property = any(${properties})), '{}')`,
        }))
            .execute();
    }
    async upsertJobStatus(...jobStatus) {
        if (jobStatus.length === 0) {
            return;
        }
        const values = jobStatus.map((row) => ({ ...row, assetId: asUuid(row.assetId) }));
        try {
            await this.db
                .insertInto('asset_job_status')
                .values(values)
                .onConflict((oc) => oc.column('assetId').doUpdateSet((eb) => removeUndefinedKeys({
                duplicatesDetectedAt: eb.ref('excluded.duplicatesDetectedAt'),
                facesRecognizedAt: eb.ref('excluded.facesRecognizedAt'),
                metadataExtractedAt: eb.ref('excluded.metadataExtractedAt'),
                ocrAt: eb.ref('excluded.ocrAt'),
            }, values[0])))
                .execute();
        }
        catch (error) {
            if (isStaleAssetForeignKeyConstraint(error)) {
                const existingRows = await this.filterRowsForExistingAssets(jobStatus);
                if (existingRows.length > 0 && existingRows.length < jobStatus.length) {
                    await this.upsertJobStatus(...existingRows);
                }
                return;
            }
            throw error;
        }
    }
    getMetadata(assetId) {
        return this.db
            .selectFrom('asset_metadata')
            .select(['key', 'value', 'updatedAt'])
            .where('assetId', '=', assetId)
            .execute();
    }
    upsertMetadata(id, items) {
        if (items.length === 0) {
            return [];
        }
        return this.db
            .insertInto('asset_metadata')
            .values(items.map((item) => ({ assetId: id, ...item })))
            .onConflict((oc) => oc
            .columns(['assetId', 'key'])
            .doUpdateSet((eb) => ({ key: eb.ref('excluded.key'), value: eb.ref('excluded.value') })))
            .returning(['key', 'value', 'updatedAt'])
            .execute();
    }
    upsertBulkMetadata(items) {
        return this.db
            .insertInto('asset_metadata')
            .values(items)
            .onConflict((oc) => oc
            .columns(['assetId', 'key'])
            .doUpdateSet((eb) => ({ key: eb.ref('excluded.key'), value: eb.ref('excluded.value') })))
            .returning(['assetId', 'key', 'value', 'updatedAt'])
            .execute();
    }
    getMetadataByKey(assetId, key) {
        return this.db
            .selectFrom('asset_metadata')
            .select(['key', 'value', 'updatedAt'])
            .where('assetId', '=', assetId)
            .where('key', '=', key)
            .executeTakeFirst();
    }
    async deleteMetadataByKey(id, key) {
        await this.db.deleteFrom('asset_metadata').where('assetId', '=', id).where('key', '=', key).execute();
    }
    async deleteBulkMetadata(items) {
        if (items.length === 0) {
            return;
        }
        await this.db.transaction().execute(async (tx) => {
            for (const { assetId, key } of items) {
                await tx.deleteFrom('asset_metadata').where('assetId', '=', assetId).where('key', '=', key).execute();
            }
        });
    }
    create(asset) {
        return this.db.insertInto('asset').values(asset).returningAll().executeTakeFirstOrThrow();
    }
    async createAll(assets) {
        if (assets.length === 0) {
            return [];
        }
        const ids = await this.db.insertInto('asset').values(assets).returning('id').execute();
        return ids.map(({ id }) => id);
    }
    getByDayOfYear(ownerIds, { year, day, month }) {
        return this.db
            .with('res', (qb) => qb
            .with('today', (qb) => qb
            .selectFrom((eb) => eb
            .fn('generate_series', [
            sql `(select date_part('year', min(("localDateTime" at time zone 'UTC')::date))::int from asset)`,
            sql `${year - 1}`,
        ])
            .as('year'))
            .select((eb) => eb.fn('make_date', [sql `year::int`, sql `${month}::int`, sql `${day}::int`]).as('date')))
            .selectFrom('today')
            .innerJoinLateral((qb) => qb
            .selectFrom('asset')
            .select(['asset.id', 'asset.localDateTime'])
            .innerJoin('asset_job_status', 'asset.id', 'asset_job_status.assetId')
            .where(sql `(asset."localDateTime" at time zone 'UTC')::date`, '=', sql `today.date`)
            .where('asset.ownerId', '=', anyUuid(ownerIds))
            .where('asset.visibility', '=', AssetVisibility.Timeline)
            .where((eb) => eb.exists((qb) => qb
            .selectFrom('asset_file')
            .whereRef('assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.Preview)))
            .where('asset.deletedAt', 'is', null)
            .orderBy(sql `(asset."localDateTime" at time zone 'UTC')::date`, 'desc')
            .limit(20)
            .as('a'), (join) => join.onTrue())
            .selectAll('a'))
            .selectFrom('res')
            .select(sql `date_part('year', ("localDateTime" at time zone 'UTC')::date)::int`.as('year'))
            .select((eb) => eb.fn.jsonAgg(eb.table('res')).as('assets'))
            .groupBy(sql `("localDateTime" at time zone 'UTC')::date`)
            .orderBy(sql `("localDateTime" at time zone 'UTC')::date`, 'desc')
            .execute();
    }
    getByIds(ids, authUserId) {
        return this.db
            .selectFrom('asset')
            .selectAll('asset')
            .select(projectedDuration)
            .$if(!!authUserId, (qb) => qb.select((eb) => favoriteExistsFor(eb, authUserId).as('isFavoriteForUser')))
            .where('asset.id', '=', anyUuid(ids))
            .execute();
    }
    getByIdsWithAllRelationsButStacks(ids, viewingUserId, authUserId) {
        return this.db
            .selectFrom('asset')
            .selectAll('asset')
            .select(projectedDuration)
            .select(withFacesAndPeople({ viewingUserId }))
            .select(withTags)
            .$call(withExif)
            .$if(!!authUserId, (qb) => qb.select((eb) => favoriteExistsFor(eb, authUserId).as('isFavoriteForUser')))
            .where('asset.id', '=', anyUuid(ids))
            .execute();
    }
    async deleteAll(ownerId) {
        await this.db.deleteFrom('asset').where('ownerId', '=', ownerId).execute();
    }
    getByLibraryIdAndOriginalPath(libraryId, originalPath) {
        return this.db
            .selectFrom('asset')
            .selectAll('asset')
            .where('libraryId', '=', asUuid(libraryId))
            .where('originalPath', '=', originalPath)
            .limit(1)
            .executeTakeFirst();
    }
    async getLivePhotoCount(motionId) {
        const [{ count }] = await this.db
            .selectFrom('asset')
            .select((eb) => eb.fn.countAll().as('count'))
            .where('livePhotoVideoId', '=', asUuid(motionId))
            .execute();
        return count;
    }
    getFileSamples() {
        return this.db.selectFrom('asset_file').select(['assetId', 'path']).limit(sql.lit(3)).execute();
    }
    getForCopy(id) {
        return this.db
            .selectFrom('asset')
            .select(['id', 'stackId', 'originalPath', 'isFavorite'])
            .select(withFiles)
            .where('id', '=', asUuid(id))
            .limit(1)
            .executeTakeFirst();
    }
    getById(id, { exifInfo, faces, files, library, owner, smartSearch, stack, tags, edits } = {}, authUserId) {
        return this.db
            .selectFrom('asset')
            .selectAll('asset')
            .select(projectedDuration)
            .where('asset.id', '=', asUuid(id))
            .$if(!!exifInfo, withExif)
            .$if(!!faces, (qb) => qb
            .select(faces?.person ? withFacesAndPeople({ viewingUserId: faces.viewingUserId }) : withFaces)
            .$narrowType())
            .$if(!!library, (qb) => qb.select(withLibrary))
            .$if(!!owner, (qb) => qb.select(withOwner))
            .$if(!!smartSearch, withSmartSearch)
            .$if(!!stack, (qb) => qb
            .leftJoin('stack', 'stack.id', 'asset.stackId')
            .$if(!stack.assets, (qb) => qb.select((eb) => eb.fn.toJson(eb.table('stack')).$castTo().as('stack')))
            .$if(!!stack.assets, (qb) => qb
            .leftJoinLateral((eb) => eb
            .selectFrom('asset as stacked')
            .selectAll('stack')
            .select(sql `array_agg(to_json(stacked) ORDER BY stacked."fileCreatedAt" ASC)`.as('assets'))
            .whereRef('stacked.stackId', '=', 'stack.id')
            .whereRef('stacked.id', '!=', 'stack.primaryAssetId')
            .where('stacked.deletedAt', 'is', null)
            .where('stacked.visibility', '=', AssetVisibility.Timeline)
            .groupBy('stack.id')
            .as('stacked_assets'), (join) => join.on('stack.id', 'is not', null))
            .select((eb) => eb.fn.toJson(eb.table('stacked_assets')).as('stack'))))
            .$if(!!files, (qb) => qb.select(withFiles))
            .$if(!!tags, (qb) => qb.select(withTags))
            .$if(!!edits, (qb) => qb.select(withEdits))
            .$if(!!authUserId, (qb) => qb.select((eb) => favoriteExistsFor(eb, authUserId).as('isFavoriteForUser')))
            .limit(1)
            .executeTakeFirst();
    }
    async updateAll(ids, options) {
        if (ids.length === 0) {
            return;
        }
        await this.db.updateTable('asset').set(options).where('id', '=', anyUuid(ids)).execute();
    }
    async updateByLibraryId(libraryId, options) {
        await this.db.updateTable('asset').set(options).where('libraryId', '=', asUuid(libraryId)).execute();
    }
    async update(asset, authUserId) {
        const value = omitBy(asset, isUndefined);
        delete value.id;
        if (!isEmpty(value)) {
            return this.db
                .with('asset', (qb) => qb.updateTable('asset').set(asset).where('id', '=', asUuid(asset.id)).returningAll())
                .selectFrom('asset')
                .selectAll('asset')
                .select(projectedDuration)
                .$call(withExif)
                .$call((qb) => qb.select(withFaces))
                .$call((qb) => qb.select(withEdits))
                .$if(!!authUserId, (qb) => qb.select((eb) => favoriteExistsFor(eb, authUserId).as('isFavoriteForUser')))
                .executeTakeFirst();
        }
        return this.getById(asset.id, { exifInfo: true, faces: {}, edits: true }, authUserId);
    }
    async remove(asset) {
        await this.db.deleteFrom('asset').where('id', '=', asUuid(asset.id)).execute();
    }
    getByChecksum({ ownerId, libraryId, checksum }) {
        return this.db
            .selectFrom('asset')
            .selectAll('asset')
            .where('ownerId', '=', asUuid(ownerId))
            .where('checksum', '=', checksum)
            .$call((qb) => (libraryId ? qb.where('libraryId', '=', asUuid(libraryId)) : qb.where('libraryId', 'is', null)))
            .limit(1)
            .executeTakeFirst();
    }
    getByChecksums(userId, checksums) {
        if (checksums.length === 0) {
            return Promise.resolve([]);
        }
        return this._getByChecksumsWithTombstones(userId, checksums);
    }
    async _getByChecksumsWithTombstones(userId, checksums) {
        // PATCH 008 (noodle-gallery-patches): the duplicate-checksum
        // tombstone table is no longer consulted on this path. Only
        // live assets count as duplicates, so a file whose earlier
        // copy was trashed in a duplicate cleanup can be uploaded
        // again. See patches/008-tombstone-no-veto/README.md.
        // (PATCH 009 tried removing this live check too; it was
        // reverted the same day - see the 009 README for why.)
        return this.db
            .selectFrom('asset')
            .select(['id', 'checksum', 'deletedAt'])
            .where('ownerId', '=', asUuid(userId))
            .where('checksum', 'in', checksums)
            .execute();
    }
    async getUploadAssetIdByChecksum(ownerId, checksum) {
        const asset = await this.db
            .selectFrom('asset')
            .select('id')
            .where('ownerId', '=', asUuid(ownerId))
            .where('checksum', '=', checksum)
            .where('libraryId', 'is', null)
            .limit(1)
            .executeTakeFirst();
        if (asset) {
            return asset.id;
        }
        // PATCH 008 (noodle-gallery-patches): no tombstone fallback.
        // A checksum whose only record is a trashed duplicate no
        // longer vetoes a fresh upload; the upload proceeds as new.
        // This function must keep returning the live id when one
        // exists: the upload flow's checksum-constraint recovery
        // path calls it after the database rejects a duplicate
        // insert, and treats "no id found" as a server error
        // (that is what patch 009 broke - see the 009 README).
        return undefined;
    }
    findLivePhotoMatch(options) {
        const { ownerId, libraryId, otherAssetId, livePhotoCID, type } = options;
        return this.db
            .selectFrom('asset')
            .select(['asset.id', 'asset.ownerId'])
            .innerJoin('asset_exif', 'asset.id', 'asset_exif.assetId')
            .where('id', '!=', asUuid(otherAssetId))
            .where('ownerId', '=', asUuid(ownerId))
            .$call((qb) => (libraryId ? qb.where('libraryId', '=', asUuid(libraryId)) : qb.where('libraryId', 'is', null)))
            .where('type', '=', type)
            .where('asset_exif.livePhotoCID', '=', livePhotoCID)
            .limit(1)
            .executeTakeFirst();
    }
    getStatistics(ownerId, { visibility, isFavorite, isTrashed }) {
        return this.db
            .selectFrom('asset')
            .select((eb) => eb.fn.countAll().filterWhere('type', '=', AssetType.Audio).as(AssetType.Audio))
            .select((eb) => eb.fn.countAll().filterWhere('type', '=', AssetType.Image).as(AssetType.Image))
            .select((eb) => eb.fn.countAll().filterWhere('type', '=', AssetType.Video).as(AssetType.Video))
            .select((eb) => eb.fn.countAll().filterWhere('type', '=', AssetType.Other).as(AssetType.Other))
            .where('ownerId', '=', asUuid(ownerId))
            .$if(visibility === undefined, withDefaultVisibility)
            .$if(!!visibility, (qb) => qb.where('asset.visibility', '=', visibility))
            .$if(isFavorite !== undefined, (qb) => qb.where('isFavorite', '=', isFavorite))
            .$if(!!isTrashed, (qb) => qb.where('asset.status', '!=', AssetStatus.Deleted))
            .where('deletedAt', isTrashed ? 'is not' : 'is', null)
            .executeTakeFirstOrThrow();
    }
    getCalendarHeatmap(ownerId, dto) {
        const dateColumns = {
            [CalendarHeatmapType.Upload]: { order: AssetOrderBy.CreatedAt, column: 'createdAt' },
            [CalendarHeatmapType.Taken]: { order: AssetOrderBy.TakenAt, column: 'localDateTime' },
        };
        const { order, column } = dateColumns[dto.type];
        const date = truncatedDate(order, TimeBucketSize.Day);
        return this.db
            .selectFrom('asset')
            .select(date.as('date'))
            .select((eb) => eb.fn.countAll().as('count'))
            .where('ownerId', '=', asUuid(ownerId))
            .where(column, '>=', dto.from)
            .where(column, '<', dto.to)
            .where('deletedAt', 'is', null)
            .groupBy(date)
            .orderBy('date', 'asc')
            .execute();
    }
    async getTimeBuckets(options, auth) {
        const bucketSize = options.bucketSize ?? TimeBucketSize.Month;
        const order = options.order === AssetOrder.Asc ? AssetOrder.Asc : AssetOrder.Desc;
        return this.db
            .with('asset', (qb) => withTimeBucketAssetFilters(qb
            .selectFrom('asset')
            .select([truncatedDate(options.orderBy, bucketSize).as('timeBucket'), 'asset.id']), options, auth.user.id))
            .with('bucket_counts', (qb) => qb
            .selectFrom('asset')
            .select(['timeBucket'])
            .select((eb) => eb.fn.countAll().as('count'))
            .groupBy('timeBucket'))
            .selectFrom('bucket_counts')
            .select(sql `("bucket_counts"."timeBucket" AT TIME ZONE 'UTC')::date::text`.as('timeBucket'))
            .select('bucket_counts.count')
            .orderBy('bucket_counts.timeBucket', order)
            .execute();
    }
    getTimeBucket(timeBucket, options, auth) {
        const order = options.order === AssetOrder.Asc ? AssetOrder.Asc : AssetOrder.Desc;
        const bucketSize = options.bucketSize ?? TimeBucketSize.Month;
        const bucket = timeBucket.replace(/^[+-]/, '');
        const query = this.db
            .with('filtered', (qb) => withTimeBucketAssetFilters(qb
            .selectFrom('asset')
            .select('asset.id')
            .$if(options.orderBy === AssetOrderBy.CreatedAt, (qb) => qb.where('asset.createdAt', '>=', sql `${bucket}::timestamp AT TIME ZONE 'UTC'`).where('asset.createdAt', '<', sql `(${bucket}::timestamp + ${sql.lit(`1 ${dateTruncUnitForTimeBucketSize(bucketSize)}`)}::interval) AT TIME ZONE 'UTC'`))
            .$if(options.orderBy !== AssetOrderBy.CreatedAt, (qb) => qb.where(truncatedDate(options.orderBy, bucketSize), '=', bucket)), options, auth.user.id))
            .with('cte', (qb) => qb
            .selectFrom('filtered')
            .innerJoin('asset', 'asset.id', 'filtered.id')
            .innerJoin('asset_exif', 'asset.id', 'asset_exif.assetId')
            .select((eb) => [
            projectedDuration(eb),
            'asset.id',
            'asset.visibility',
            auth.sharedLink
                ? sql `false`.as('isFavorite')
                : favoriteExistsFor(eb, auth.user.id).as('isFavorite'),
            sql `asset.type = 'IMAGE'`.as('isImage'),
            sql `asset."deletedAt" is not null`.as('isTrashed'),
            'asset.livePhotoVideoId',
            sql `extract(epoch from (asset."localDateTime" AT TIME ZONE 'UTC' - asset."fileCreatedAt" at time zone 'UTC'))::real / 3600`.as('localOffsetHours'),
            'asset.ownerId',
            'asset.status',
            sql `asset."fileCreatedAt" at time zone 'utc'`.as('fileCreatedAt'),
            sql `asset."createdAt" at time zone 'utc'`.as('createdAt'),
            eb.fn('encode', ['asset.thumbhash', sql.lit('base64')]).as('thumbhash'),
            'asset_exif.projectionType',
            eb.fn
                .coalesce(eb
                .case()
                .when(sql `asset."height" = 0 or asset."width" = 0`)
                .then(eb.lit(1))
                .else(sql `round(asset."width"::numeric / asset."height"::numeric, 3)`)
                .end(), eb.lit(1))
                .as('ratio'),
        ])
            .$if(!isMetadataHidden(auth), (qb) => qb.select(['asset_exif.city', 'asset_exif.country']))
            .$if(!!options.withCoordinates, (qb) => qb.select(['asset_exif.latitude', 'asset_exif.longitude']))
            .$if(!!options.withStacked, (qb) => qb
            .leftJoinLateral((eb) => eb
            .selectFrom('asset as stacked')
            .select(sql `array[stacked."stackId"::text, count('stacked')::text]`.as('stack'))
            .whereRef('stacked.stackId', '=', 'asset.stackId')
            .where('stacked.deletedAt', 'is', null)
            .where('stacked.visibility', '=', AssetVisibility.Timeline)
            .$if(!!options.albumId, (qb) => qb.where(albumStackBadge(options, auth.user.id)))
            .groupBy('stacked.stackId')
            .having(stackHasSeveralLiveAssets)
            .as('stacked_assets'), (join) => join.onTrue())
            .select('stack'))
            .orderBy(options.orderBy === AssetOrderBy.CreatedAt
            ? sql `"createdAt"`
            : sql `(asset."localDateTime" AT TIME ZONE 'UTC')::date`, order)
            .orderBy('asset.fileCreatedAt', order)
            .orderBy('asset.originalFileName', order))
            .with('agg', (qb) => qb
            .selectFrom('cte')
            .select((eb) => [
            eb.fn.coalesce(eb.fn('array_agg', ['duration']), sql.lit('{}')).as('duration'),
            eb.fn.coalesce(eb.fn('array_agg', ['id']), sql.lit('{}')).as('id'),
            eb.fn.coalesce(eb.fn('array_agg', ['visibility']), sql.lit('{}')).as('visibility'),
            eb.fn.coalesce(eb.fn('array_agg', ['isFavorite']), sql.lit('{}')).as('isFavorite'),
            eb.fn.coalesce(eb.fn('array_agg', ['isImage']), sql.lit('{}')).as('isImage'),
            eb.fn.coalesce(eb.fn('array_agg', ['isTrashed']), sql.lit('{}')).as('isTrashed'),
            eb.fn.coalesce(eb.fn('array_agg', ['livePhotoVideoId']), sql.lit('{}')).as('livePhotoVideoId'),
            eb.fn.coalesce(eb.fn('array_agg', ['fileCreatedAt']), sql.lit('{}')).as('fileCreatedAt'),
            eb.fn.coalesce(eb.fn('array_agg', ['localOffsetHours']), sql.lit('{}')).as('localOffsetHours'),
            eb.fn.coalesce(eb.fn('array_agg', ['createdAt']), sql.lit('{}')).as('createdAt'),
            eb.fn.coalesce(eb.fn('array_agg', ['ownerId']), sql.lit('{}')).as('ownerId'),
            eb.fn.coalesce(eb.fn('array_agg', ['projectionType']), sql.lit('{}')).as('projectionType'),
            eb.fn.coalesce(eb.fn('array_agg', ['ratio']), sql.lit('{}')).as('ratio'),
            eb.fn.coalesce(eb.fn('array_agg', ['status']), sql.lit('{}')).as('status'),
            eb.fn.coalesce(eb.fn('array_agg', ['thumbhash']), sql.lit('{}')).as('thumbhash'),
        ])
            .$if(!isMetadataHidden(auth), (qb) => qb.select((eb) => [
            eb.fn.coalesce(eb.fn('array_agg', ['city']), sql.lit('{}')).as('city'),
            eb.fn.coalesce(eb.fn('array_agg', ['country']), sql.lit('{}')).as('country'),
        ]))
            .$if(!!options.withCoordinates, (qb) => qb.select((eb) => [
            eb.fn.coalesce(eb.fn('array_agg', ['latitude']), sql.lit('{}')).as('latitude'),
            eb.fn.coalesce(eb.fn('array_agg', ['longitude']), sql.lit('{}')).as('longitude'),
        ]))
            .$if(!!options.withStacked, (qb) => qb.select((eb) => eb.fn.coalesce(eb.fn('json_agg', ['stack']), sql.lit('[]')).as('stack'))))
            .selectFrom('agg')
            .select(sql `to_json(agg)::text`.as('assets'));
        return query.executeTakeFirstOrThrow();
    }
    async getAssetIdByCity(ownerId, { minAssetsPerField, maxFields, timelineSpaceIds }) {
        const items = await this.db
            .with('cities', (qb) => qb
            .selectFrom('asset_exif')
            .select('city')
            .where('city', 'is not', null)
            .groupBy('city')
            .having((eb) => eb.fn('count', [eb.ref('assetId')]), '>=', minAssetsPerField))
            .selectFrom('asset')
            .innerJoin('asset_exif', 'asset.id', 'asset_exif.assetId')
            .innerJoin('cities', 'asset_exif.city', 'cities.city')
            .distinctOn('asset_exif.city')
            .select(['assetId as data', 'asset_exif.city as value'])
            .$narrowType()
            .where((eb) => ownedOrSharedWithViewer(expressionBuilder(), eb('asset.ownerId', '=', asUuid(ownerId)), timelineSpaceIds?.length
            ? { scope: { spaceIds: timelineSpaceIds }, albumTimelineGate: 'space-tab' }
            : undefined))
            .where('visibility', '=', AssetVisibility.Timeline)
            .where('type', '=', AssetType.Image)
            .where('deletedAt', 'is', null)
            .limit(maxFields)
            .execute();
        return { fieldName: 'exifInfo.city', items };
    }
    async getRecentlyCreatedAssetIds(ownerId, maxAssets) {
        const items = await this.db
            .selectFrom('asset')
            .select(['id as data', 'createdAt as value'])
            .where('ownerId', '=', asUuid(ownerId))
            .where('asset.visibility', '=', AssetVisibility.Timeline)
            .where('type', '=', AssetType.Image)
            .where('deletedAt', 'is', null)
            .orderBy('value', 'desc')
            .limit(maxAssets)
            .execute();
        return { fieldName: 'createdAt', items };
    }
    async upsertFile(file) {
        try {
            await this.db
                .insertInto('asset_file')
                .values(file)
                .onConflict((oc) => oc.columns(['assetId', 'type', 'isEdited']).doUpdateSet((eb) => ({
                path: eb.ref('excluded.path'),
            })))
                .execute();
        }
        catch (error) {
            if (isStaleAssetForeignKeyConstraint(error)) {
                return;
            }
            throw error;
        }
    }
    async upsertFiles(files) {
        if (files.length === 0) {
            return;
        }
        try {
            await this.db
                .insertInto('asset_file')
                .values(files)
                .onConflict((oc) => oc.columns(['assetId', 'type', 'isEdited']).doUpdateSet((eb) => ({
                path: eb.ref('excluded.path'),
                isProgressive: eb.ref('excluded.isProgressive'),
                isTransparent: eb.ref('excluded.isTransparent'),
            })))
                .execute();
        }
        catch (error) {
            if (isStaleAssetForeignKeyConstraint(error)) {
                const existingFiles = await this.filterRowsForExistingAssets(files);
                if (existingFiles.length > 0 && existingFiles.length < files.length) {
                    await this.upsertFiles(existingFiles);
                }
                return;
            }
            throw error;
        }
    }
    async deleteFile({ assetId, type, edited, }) {
        await this.db
            .deleteFrom('asset_file')
            .where('assetId', '=', asUuid(assetId))
            .where('type', '=', type)
            .$if(edited !== undefined, (qb) => qb.where('isEdited', '=', edited))
            .execute();
    }
    async deleteFiles(files) {
        if (files.length === 0) {
            return;
        }
        await this.db
            .deleteFrom('asset_file')
            .where('id', '=', anyUuid(files.map((file) => file.id)))
            .execute();
    }
    detectOfflineExternalAssets(libraryId, isInLibrary) {
        return this.db.transaction().execute(async (trx) => {
            const query = trx
                .selectFrom('asset')
                .select(['asset.id', 'asset.originalPath'])
                .where('asset.libraryId', '=', asUuid(libraryId))
                .where('asset.isOffline', '=', false)
                .where('asset.isExternal', '=', true);
            await sql `declare offline_check no scroll cursor for ${query}`.execute(trx);
            const fetchBatch = async () => {
                const { rows } = await sql `
          fetch ${sql.lit(JOBS_LIBRARY_PAGINATION_SIZE)} from offline_check
        `.execute(trx);
                return rows;
            };
            const deletedAt = new Date();
            let count = 0;
            for (let rows = await fetchBatch(); rows.length > 0; rows = await fetchBatch()) {
                const ids = rows.filter(({ originalPath }) => !isInLibrary(originalPath)).map(({ id }) => id);
                if (ids.length === 0) {
                    continue;
                }
                const { numUpdatedRows } = await trx
                    .updateTable('asset')
                    .set({ isOffline: true, deletedAt })
                    .where('id', '=', anyUuid(ids))
                    .where('isOffline', '=', false)
                    .executeTakeFirst();
                count += Number(numUpdatedRows);
            }
            return count;
        });
    }
    async filterNewExternalAssetPaths(libraryId, paths) {
        const result = await this.db
            .selectFrom(unnest(paths).as('path'))
            .select('path')
            .where((eb) => eb.not(eb.exists(this.db
            .selectFrom('asset')
            .select('originalPath')
            .whereRef('asset.originalPath', '=', eb.ref('path'))
            .where('libraryId', '=', asUuid(libraryId))
            .where('isExternal', '=', true))))
            .execute();
        return result.map((row) => row.path);
    }
    async getLibraryAssetCount(libraryId) {
        const { count } = await this.db
            .selectFrom('asset')
            .select((eb) => eb.fn.countAll().as('count'))
            .where('libraryId', '=', asUuid(libraryId))
            .executeTakeFirstOrThrow();
        return count;
    }
    buildGetForOriginal(ids, isEdited) {
        return this.db
            .selectFrom('asset')
            .select('asset.id')
            .select('originalFileName')
            .where('asset.id', 'in', ids)
            .$if(isEdited, (qb) => qb.select((eb) => eb
            .selectFrom('asset_file')
            .select('asset_file.path')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.isEdited', '=', true)
            .where('asset_file.type', 'in', [AssetFileType.FullSize, AssetFileType.EncodedVideo])
            .orderBy('asset_file.type', 'asc')
            .limit(1)
            .as('editedPath')))
            .select('originalPath');
    }
    getForOriginal(id, isEdited) {
        return this.buildGetForOriginal([id], isEdited).executeTakeFirstOrThrow();
    }
    getForOriginals(ids, isEdited) {
        return this.buildGetForOriginal(ids, isEdited).execute();
    }
    async getForThumbnail(id, type, isEdited) {
        const types = type === AssetFileType.Thumbnail ? [AssetFileType.Thumbnail, AssetFileType.Preview] : [type];
        return this.db
            .selectFrom('asset')
            .where('asset.id', '=', id)
            .leftJoin('asset_file', (join) => join.onRef('asset.id', '=', 'asset_file.assetId').on('asset_file.type', 'in', types))
            .select(['asset.originalPath', 'asset.originalFileName', 'asset_file.path as path'])
            .orderBy(sql `case when asset_file.type = ${type} then 0 else 1 end`)
            .orderBy('asset_file.isEdited', isEdited ? 'desc' : 'asc')
            .executeTakeFirstOrThrow();
    }
    async getForVideo(id) {
        return this.db
            .selectFrom('asset')
            .select(['asset.originalPath'])
            .select((eb) => eb
            .selectFrom('asset_file')
            .select('asset_file.path')
            .whereRef('asset_file.assetId', '=', 'asset.id')
            .where('asset_file.type', '=', AssetFileType.EncodedVideo)
            .orderBy('asset_file.isEdited', 'desc')
            .limit(1)
            .as('encodedVideoPath'))
            .where('asset.id', '=', id)
            .where('asset.type', '=', AssetType.Video)
            .executeTakeFirst();
    }
    async getForOcr(id) {
        return this.db
            .selectFrom('asset')
            .where('asset.id', '=', id)
            .select(withEdits)
            .innerJoin('asset_exif', (join) => join.onRef('asset_exif.assetId', '=', 'asset.id'))
            .select(['asset_exif.exifImageWidth', 'asset_exif.exifImageHeight', 'asset_exif.orientation'])
            .executeTakeFirst();
    }
    async getForEdit(id) {
        return this.db
            .selectFrom('asset')
            .select(['asset.type', 'asset.livePhotoVideoId', 'asset.originalPath', 'asset.originalFileName'])
            .where('asset.id', '=', id)
            .innerJoin('asset_exif', (join) => join.onRef('asset_exif.assetId', '=', 'asset.id'))
            .select([
            'asset_exif.exifImageWidth',
            'asset_exif.exifImageHeight',
            'asset_exif.orientation',
            'asset_exif.projectionType',
        ])
            .executeTakeFirst();
    }
    async getForMetadataExtractionTags(id) {
        return this.db
            .selectFrom('asset_exif')
            .select('asset_exif.tags')
            .where('asset_exif.assetId', '=', id)
            .executeTakeFirst();
    }
    async getForFaces(id) {
        return this.db
            .selectFrom('asset')
            .innerJoin('asset_exif', (join) => join.onRef('asset_exif.assetId', '=', 'asset.id'))
            .select(['asset_exif.exifImageHeight', 'asset_exif.exifImageWidth', 'asset_exif.orientation'])
            .select(withEdits)
            .where('asset.id', '=', id)
            .executeTakeFirstOrThrow();
    }
    async getForUpdateTags(id) {
        return this.db
            .selectFrom('asset')
            .select((eb) => jsonArrayFrom(eb
            .selectFrom('tag')
            .select('tag.value')
            .innerJoin('tag_asset', 'tag.id', 'tag_asset.tagId')
            .whereRef('asset.id', '=', 'tag_asset.assetId')).as('tags'))
            .where('asset.id', '=', id)
            .executeTakeFirstOrThrow();
    }
    async filterRowsForExistingAssets(rows) {
        const assetIds = [...new Set(rows.map(({ assetId }) => assetId))];
        const existingAssets = await this.db.selectFrom('asset').select('id').where('id', 'in', assetIds).execute();
        const existingAssetIds = new Set(existingAssets.map(({ id }) => id));
        return rows.filter(({ assetId }) => existingAssetIds.has(assetId));
    }
};
__decorate([
    GenerateSql({
        params: [
            {
                exif: { dateTimeOriginal: DummyValue.DATE, lockedProperties: ['dateTimeOriginal'] },
                lockedPropertiesBehavior: 'append',
            },
        ],
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "upsertExif", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID], { model: DummyValue.STRING }] }),
    Chunked(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Object]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "updateAllExif", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID], DummyValue.NUMBER, DummyValue.STRING] }),
    Chunked(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Number, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "updateDateTimeOriginal", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, ['description']] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Array]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "unlockProperties", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getMetadata", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getMetadataByKey", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "deleteMetadataByKey", null);
__decorate([
    GenerateSql({ params: [[{ assetId: DummyValue.UUID, key: DummyValue.STRING }]] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "deleteBulkMetadata", null);
__decorate([
    ChunkedArray({ chunkSize: 4000 }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "createAll", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, { year: 2000, day: 1, month: 1 }] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Object]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByDayOfYear", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID]] }, { name: 'with authUserId', params: [[DummyValue.UUID], DummyValue.UUID] }),
    ChunkedArray(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByIds", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID]] }, { name: 'with authUserId', params: [[DummyValue.UUID], DummyValue.UUID, DummyValue.UUID] }),
    ChunkedArray({ paramIndex: 0 }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, String, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByIdsWithAllRelationsButStacks", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "deleteAll", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, DummyValue.STRING] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByLibraryIdAndOriginalPath", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getLivePhotoCount", null);
__decorate([
    GenerateSql(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getFileSamples", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getForCopy", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }, { name: 'with authUserId', params: [DummyValue.UUID, {}, DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getById", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID], {}] }),
    Chunked(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Object]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "updateAll", null);
__decorate([
    GenerateSql({ params: [{ ownerId: DummyValue.UUID, libraryId: DummyValue.UUID, checksum: DummyValue.BUFFER }] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByChecksum", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, [DummyValue.BUFFER]] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Array]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getByChecksums", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, DummyValue.BUFFER] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Buffer]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getUploadAssetIdByChecksum", null);
__decorate([
    GenerateSql({
        params: [DummyValue.UUID, { from: DummyValue.DATE, to: DummyValue.DATE, type: CalendarHeatmapType.Upload }],
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getCalendarHeatmap", null);
__decorate([
    GenerateSql({ params: [{}, { user: { id: DummyValue.UUID } }] }, { params: [{ bucketSize: TimeBucketSize.Year }, { user: { id: DummyValue.UUID } }] }, { params: [{ bucketSize: TimeBucketSize.Day }, { user: { id: DummyValue.UUID } }] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getTimeBuckets", null);
__decorate([
    GenerateSql({ params: [DummyValue.TIME_BUCKET, { withStacked: true }, { user: { id: DummyValue.UUID } }] }, { params: ['2000-01-01', { bucketSize: TimeBucketSize.Year }, { user: { id: DummyValue.UUID } }] }, { params: ['2000-01-02', { bucketSize: TimeBucketSize.Day }, { user: { id: DummyValue.UUID } }] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getTimeBucket", null);
__decorate([
    GenerateSql({
        params: [DummyValue.UUID, { minAssetsPerField: 5, maxFields: 12, timelineSpaceIds: [DummyValue.UUID] }],
    }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getAssetIdByCity", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, 12] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Number]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getRecentlyCreatedAssetIds", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, () => true] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Function]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "detectOfflineExternalAssets", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, [DummyValue.STRING]] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Array]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "filterNewExternalAssetPaths", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, true] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Boolean]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getForOriginal", null);
__decorate([
    GenerateSql({ params: [[DummyValue.UUID], true] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Array, Boolean]),
    __metadata("design:returntype", void 0)
], AssetRepository.prototype, "getForOriginals", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID, AssetFileType.Preview, true] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, Boolean]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForThumbnail", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForVideo", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForOcr", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForEdit", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForMetadataExtractionTags", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForFaces", null);
__decorate([
    GenerateSql({ params: [DummyValue.UUID] }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AssetRepository.prototype, "getForUpdateTags", null);
AssetRepository = __decorate([
    Injectable(),
    __param(0, InjectKysely()),
    __metadata("design:paramtypes", [Function])
], AssetRepository);
export { AssetRepository };
//# sourceMappingURL=asset.repository.js.map