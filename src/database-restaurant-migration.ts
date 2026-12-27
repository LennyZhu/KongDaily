import type { SQLiteDatabase } from 'expo-sqlite';

/** The caller owns the exclusive transaction, including the version write and rollback. */
export async function migrateRestaurantFavorites(db: SQLiteDatabase) {
  await expandFacilityFavorites(db, 17);
}

export async function migrateSupermarketFavorites(db: SQLiteDatabase) {
  await expandFacilityFavorites(db, 19);
}

async function expandFacilityFavorites(db: SQLiteDatabase, version: 17 | 19) {
  const additional = version === 19 ? ",'supermarkets'" : '';
  await db.execAsync(`
    CREATE TABLE facility_favorites_v${version} (
      source TEXT NOT NULL CHECK (length(trim(source)) > 0),
      stable_facility_id TEXT NOT NULL CHECK (length(trim(stable_facility_id)) > 0),
      name_zh_hk_snapshot TEXT,
      name_en_snapshot TEXT,
      category_snapshot TEXT NOT NULL CHECK (category_snapshot IN ('toilets','parks','pets','restaurants'${additional})),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      CHECK (coalesce(length(trim(name_zh_hk_snapshot)),0)>0 OR coalesce(length(trim(name_en_snapshot)),0)>0),
      PRIMARY KEY (source,stable_facility_id)
    );
    INSERT INTO facility_favorites_v${version}
      (source,stable_facility_id,name_zh_hk_snapshot,name_en_snapshot,category_snapshot,created_at,updated_at)
      SELECT source,stable_facility_id,name_zh_hk_snapshot,name_en_snapshot,category_snapshot,created_at,updated_at
      FROM facility_favorites;
  `);
  const difference = await db.getFirstAsync(`SELECT * FROM (
    SELECT * FROM facility_favorites EXCEPT SELECT * FROM facility_favorites_v${version}
  ) UNION ALL SELECT * FROM (
    SELECT * FROM facility_favorites_v${version} EXCEPT SELECT * FROM facility_favorites
  ) LIMIT 1`);
  if (difference) throw new Error('Facility migration did not preserve every column');
  await db.execAsync(`
    DROP TABLE facility_favorites;
    ALTER TABLE facility_favorites_v${version} RENAME TO facility_favorites;
    PRAGMA user_version=${version};
  `);
  if (await db.getFirstAsync('PRAGMA foreign_key_check')) throw new Error('Facility migration foreign key check failed');
}
