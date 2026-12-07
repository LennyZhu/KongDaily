import type { SQLiteDatabase } from 'expo-sqlite';

/** Runs inside openAppDatabase's single exclusive transaction. Never deletes user records. */
export async function migrateMtrBusSchema(db: SQLiteDatabase) {
  await db.execAsync(`
    DROP TRIGGER require_home_pin_target;
    DROP TRIGGER remove_home_bus_pin;
    DROP TRIGGER preserve_pinned_bus_id;
    CREATE TABLE bus_route_cache_v16 (
      source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('kmbLwb','citybus','nlb','mtrBus')),
      fetched_at INTEGER NOT NULL, payload TEXT NOT NULL
    );
    INSERT INTO bus_route_cache_v16 (source,fetched_at,payload) SELECT source,fetched_at,payload FROM bus_route_cache;
    DROP TABLE bus_route_cache;
    ALTER TABLE bus_route_cache_v16 RENAME TO bus_route_cache;
    CREATE TABLE bus_stop_cache_v16 (
      source TEXT NOT NULL CHECK (source IN ('kmbLwb','citybus','mtrBus')),
      stop_id TEXT NOT NULL, fetched_at INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(source,stop_id)
    );
    INSERT INTO bus_stop_cache_v16 (source,stop_id,fetched_at,payload) SELECT source,stop_id,fetched_at,payload FROM bus_stop_cache;
    DROP TABLE bus_stop_cache;
    ALTER TABLE bus_stop_cache_v16 RENAME TO bus_stop_cache;
    CREATE TABLE nearby_bus_sources_v16 (
      source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('kmbLwb','citybus','nlb','mtrBus')),
      origin TEXT NOT NULL, fetched_at INTEGER NOT NULL
    );
    INSERT INTO nearby_bus_sources_v16 (source,origin,fetched_at) SELECT source,origin,fetched_at FROM nearby_bus_sources;
    DROP TABLE nearby_bus_sources;
    ALTER TABLE nearby_bus_sources_v16 RENAME TO nearby_bus_sources;
    CREATE TABLE nearby_bus_stops_v16 (
      source TEXT NOT NULL CHECK (source IN ('kmbLwb','citybus','nlb','mtrBus')),
      stop_id TEXT NOT NULL, name_zh TEXT NOT NULL, name_en TEXT NOT NULL,
      street_zh TEXT NOT NULL, street_en TEXT NOT NULL,
      latitude REAL NOT NULL CHECK(latitude BETWEEN 22.12 AND 22.59),
      longitude REAL NOT NULL CHECK(longitude BETWEEN 113.82 AND 114.46), PRIMARY KEY(source,stop_id)
    );
    INSERT INTO nearby_bus_stops_v16 (source,stop_id,name_zh,name_en,street_zh,street_en,latitude,longitude)
      SELECT source,stop_id,name_zh,name_en,street_zh,street_en,latitude,longitude FROM nearby_bus_stops;
    DROP TABLE nearby_bus_stops;
    ALTER TABLE nearby_bus_stops_v16 RENAME TO nearby_bus_stops;
    CREATE INDEX nearby_bus_coordinates ON nearby_bus_stops (latitude, longitude);
    CREATE TABLE bus_favorites_v16 (
      id TEXT PRIMARY KEY NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('kmbLwb','citybus','nlb','mtrBus')),
      route_number TEXT NOT NULL, direction TEXT CHECK(direction IN ('outbound','inbound')),
      service_type TEXT, nlb_route_id TEXT, stop_id TEXT NOT NULL,
      stop_seq INTEGER NOT NULL CHECK(stop_seq > 0), repeated_stop INTEGER NOT NULL CHECK(repeated_stop IN (0,1)),
      station_zh TEXT NOT NULL, station_en TEXT NOT NULL, destination_zh TEXT NOT NULL, destination_en TEXT NOT NULL,
      destination_stop_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      pin_order INTEGER UNIQUE CHECK(pin_order BETWEEN 1 AND 3),
      mtr_reference_id TEXT, mtr_line_ref TEXT,
      CHECK(source <> 'mtrBus' OR (mtr_reference_id IS NOT NULL AND length(mtr_reference_id)>0
        AND mtr_line_ref IS NOT NULL AND length(mtr_line_ref)>0 AND direction IS NOT NULL
        AND service_type IS NULL AND nlb_route_id IS NULL))
    );
    INSERT INTO bus_favorites_v16 (id,source,route_number,direction,service_type,nlb_route_id,stop_id,stop_seq,repeated_stop,
      station_zh,station_en,destination_zh,destination_en,destination_stop_id,created_at,updated_at,pin_order)
      SELECT id,source,route_number,direction,service_type,nlb_route_id,stop_id,stop_seq,repeated_stop,
        station_zh,station_en,destination_zh,destination_en,destination_stop_id,created_at,updated_at,pin_order FROM bus_favorites;
    DROP TABLE bus_favorites;
    ALTER TABLE bus_favorites_v16 RENAME TO bus_favorites;
    CREATE TRIGGER require_home_pin_target BEFORE INSERT ON home_transport_pins
    WHEN (NEW.mode='bus' AND NOT EXISTS(SELECT 1 FROM bus_favorites WHERE id=NEW.bus_id))
      OR (NEW.mode='ferry' AND NOT EXISTS(SELECT 1 FROM ferry_favorites WHERE id=NEW.ferry_id))
      OR (NEW.mode='tram' AND NOT EXISTS(SELECT 1 FROM tram_favorites WHERE id=NEW.tram_id))
      OR (NEW.mode='gmb' AND NOT EXISTS(SELECT 1 FROM gmb_favorites WHERE id=NEW.gmb_id))
      OR (NEW.mode IN ('mtr','light_rail') AND NOT EXISTS(SELECT 1 FROM railway_favorites
        WHERE mode=NEW.mode AND line_id=NEW.line_id AND station_id=NEW.station_id AND direction_id=NEW.direction_id))
    BEGIN SELECT RAISE(ABORT,'Missing home pin target'); END;
    CREATE TRIGGER remove_home_bus_pin AFTER DELETE ON bus_favorites BEGIN
      DELETE FROM home_transport_pins WHERE bus_id=OLD.id;
    END;
    CREATE TRIGGER preserve_pinned_bus_id BEFORE UPDATE OF id ON bus_favorites
    WHEN NEW.id<>OLD.id AND EXISTS(SELECT 1 FROM home_transport_pins WHERE bus_id=OLD.id) BEGIN
      SELECT RAISE(ABORT,'Cannot change a pinned bus identity');
    END;
    PRAGMA user_version=16;
  `);
  const invalid = await db.getFirstAsync('PRAGMA foreign_key_check');
  if (invalid) throw new Error('MTR Bus migration failed foreign key validation');
}
