-- Exact SQLite schema produced by committed f9fca34 database.ts migrations; no user data.
PRAGMA foreign_keys=ON;
CREATE TABLE bus_favorites (
            id TEXT PRIMARY KEY NOT NULL,
            source TEXT NOT NULL CHECK (source IN ('kmbLwb', 'citybus', 'nlb')),
            route_number TEXT NOT NULL,
            direction TEXT CHECK (direction IN ('outbound', 'inbound')),
            service_type TEXT,
            nlb_route_id TEXT,
            stop_id TEXT NOT NULL,
            stop_seq INTEGER NOT NULL CHECK (stop_seq > 0),
            repeated_stop INTEGER NOT NULL CHECK (repeated_stop IN (0, 1)),
            station_zh TEXT NOT NULL,
            station_en TEXT NOT NULL,
            destination_zh TEXT NOT NULL,
            destination_en TEXT NOT NULL,
            destination_stop_id TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            pin_order INTEGER UNIQUE CHECK (pin_order BETWEEN 1 AND 3)
          );

CREATE TABLE bus_route_cache (
            source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('kmbLwb', 'citybus', 'nlb')),
            fetched_at INTEGER NOT NULL,
            payload TEXT NOT NULL
          );

CREATE TABLE bus_route_stop_cache (
            route_key TEXT PRIMARY KEY NOT NULL,
            fetched_at INTEGER NOT NULL,
            payload TEXT NOT NULL
          );

CREATE TABLE bus_search_history (
            history_key TEXT PRIMARY KEY NOT NULL,
            query TEXT NOT NULL,
            route_id TEXT,
            searched_at INTEGER NOT NULL
          );

CREATE TABLE bus_stop_cache (
            source TEXT NOT NULL CHECK (source IN ('kmbLwb', 'citybus')),
            stop_id TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (source, stop_id)
          );

CREATE TABLE facility_favorites (
            source TEXT NOT NULL CHECK (length(trim(source)) > 0),
            stable_facility_id TEXT NOT NULL CHECK (length(trim(stable_facility_id)) > 0),
            name_zh_hk_snapshot TEXT,
            name_en_snapshot TEXT,
            category_snapshot TEXT NOT NULL CHECK (category_snapshot IN ('toilets', 'parks', 'pets')),
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            CHECK (coalesce(length(trim(name_zh_hk_snapshot)), 0) > 0 OR coalesce(length(trim(name_en_snapshot)), 0) > 0),
            PRIMARY KEY (source, stable_facility_id)
          );

CREATE TABLE ferry_favorites (
            id TEXT PRIMARY KEY NOT NULL,
            operator_id TEXT NOT NULL CHECK (operator_id = 'hkkf'),
            route_id INTEGER NOT NULL CHECK (route_id IN (1, 2, 3, 4)),
            direction_id TEXT NOT NULL CHECK (direction_id IN ('inbound', 'outbound')),
            created_at INTEGER NOT NULL,
            CHECK (id = operator_id || ':route:' || route_id || ':' || direction_id),
            UNIQUE (operator_id, route_id, direction_id)
          );

CREATE TABLE gmb_favorites (
            id TEXT PRIMARY KEY NOT NULL,
            route_id INTEGER NOT NULL CHECK (typeof(route_id) = 'integer' AND route_id BETWEEN 1 AND 9007199254740991),
            route_seq INTEGER NOT NULL CHECK (route_seq IN (1, 2)),
            stop_seq INTEGER NOT NULL CHECK (typeof(stop_seq) = 'integer' AND stop_seq BETWEEN 1 AND 9007199254740991),
            stop_id INTEGER NOT NULL CHECK (typeof(stop_id) = 'integer' AND stop_id BETWEEN 1 AND 9007199254740991),
            region TEXT NOT NULL CHECK (region IN ('HKI', 'KLN', 'NT')),
            route_code TEXT NOT NULL CHECK (length(trim(route_code)) > 0),
            stop_zh TEXT NOT NULL CHECK (length(trim(stop_zh)) > 0),
            stop_en TEXT NOT NULL CHECK (length(trim(stop_en)) > 0),
            destination_zh TEXT NOT NULL CHECK (length(trim(destination_zh)) > 0),
            destination_en TEXT NOT NULL CHECK (length(trim(destination_en)) > 0),
            created_at INTEGER NOT NULL,
            CHECK (id = printf('%d:%d:%d:%d', route_id, route_seq, stop_seq, stop_id))
          );

CREATE TABLE home_pin_v11_orphans (
            previous_position INTEGER PRIMARY KEY,
            mode TEXT NOT NULL,
            bus_id TEXT,
            line_id TEXT,
            station_id TEXT,
            reason TEXT NOT NULL CHECK (reason = 'missing_favorite')
          );

CREATE TABLE home_transport_pins (
            position INTEGER PRIMARY KEY CHECK (position BETWEEN 1 AND 4),
            mode TEXT NOT NULL CHECK (mode IN ('bus', 'mtr', 'light_rail', 'gmb', 'ferry', 'tram')),
            bus_id TEXT UNIQUE,
            line_id TEXT,
            station_id TEXT,
            gmb_id TEXT UNIQUE,
            direction_id TEXT,
            ferry_id TEXT UNIQUE REFERENCES ferry_favorites(id) ON DELETE CASCADE,
            tram_id TEXT UNIQUE REFERENCES tram_favorites(id) ON DELETE CASCADE,
            CHECK (
              (mode = 'bus' AND bus_id IS NOT NULL AND line_id IS NULL AND station_id IS NULL AND gmb_id IS NULL AND direction_id IS NULL AND ferry_id IS NULL AND tram_id IS NULL)
              OR (mode IN ('mtr', 'light_rail') AND bus_id IS NULL AND line_id IS NOT NULL AND station_id IS NOT NULL AND gmb_id IS NULL AND direction_id IS NOT NULL AND ferry_id IS NULL AND tram_id IS NULL)
              OR (mode = 'gmb' AND bus_id IS NULL AND line_id IS NULL AND station_id IS NULL AND gmb_id IS NOT NULL AND direction_id IS NULL AND ferry_id IS NULL AND tram_id IS NULL)
              OR (mode = 'ferry' AND bus_id IS NULL AND line_id IS NULL AND station_id IS NULL AND gmb_id IS NULL AND direction_id IS NULL AND ferry_id IS NOT NULL AND tram_id IS NULL)
              OR (mode = 'tram' AND bus_id IS NULL AND line_id IS NULL AND station_id IS NULL AND gmb_id IS NULL AND direction_id IS NULL AND ferry_id IS NULL AND tram_id IS NOT NULL)
            ),
            UNIQUE (mode, line_id, station_id, direction_id)
          );

CREATE TABLE nearby_bus_sources (
            source TEXT PRIMARY KEY NOT NULL CHECK (source IN ('kmbLwb', 'citybus', 'nlb')),
            origin TEXT NOT NULL,
            fetched_at INTEGER NOT NULL
          );

CREATE TABLE nearby_bus_stops (
            source TEXT NOT NULL CHECK (source IN ('kmbLwb', 'citybus', 'nlb')),
            stop_id TEXT NOT NULL,
            name_zh TEXT NOT NULL,
            name_en TEXT NOT NULL,
            street_zh TEXT NOT NULL,
            street_en TEXT NOT NULL,
            latitude REAL NOT NULL CHECK (latitude BETWEEN 22.12 AND 22.59),
            longitude REAL NOT NULL CHECK (longitude BETWEEN 113.82 AND 114.46),
            PRIMARY KEY (source, stop_id)
          );

CREATE TABLE railway_favorites (
            mode TEXT NOT NULL CHECK (mode IN ('mtr', 'light_rail')),
            line_id TEXT NOT NULL CHECK (length(trim(line_id)) > 0),
            station_id TEXT NOT NULL CHECK (length(trim(station_id)) > 0),
            direction_id TEXT NOT NULL DEFAULT 'legacy' CHECK (
              direction_id = 'legacy' OR (mode = 'mtr' AND direction_id IN ('UP', 'DOWN'))
              OR (mode = 'light_rail' AND direction_id IN ('1', '2', 'loop'))
            ),
            line_zh_snapshot TEXT NOT NULL,
            line_en_snapshot TEXT NOT NULL,
            station_zh_snapshot TEXT NOT NULL,
            station_en_snapshot TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (mode, line_id, station_id, direction_id)
          );

CREATE TABLE tram_favorites (
            id TEXT PRIMARY KEY NOT NULL,
            stop_id INTEGER NOT NULL CHECK (typeof(stop_id) = 'integer' AND stop_id > 0),
            boarding_key TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            CHECK (id = 'td:tram:stop:' || stop_id ||
              CASE WHEN boarding_key = '' THEN '' ELSE ':boarding:' || boarding_key END),
            UNIQUE (stop_id, boarding_key)
          );

CREATE TABLE user_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            language TEXT NOT NULL CHECK (language IN ('system', 'zh-HK', 'en'))
          );

CREATE TABLE weather_cache (
            api_type TEXT NOT NULL,
            language TEXT NOT NULL CHECK (language IN ('zh-HK', 'en')),
            update_time INTEGER NOT NULL,
            fetched_at INTEGER NOT NULL,
            payload TEXT NOT NULL,
            PRIMARY KEY (api_type, language)
          );

CREATE INDEX nearby_bus_coordinates ON nearby_bus_stops (latitude, longitude);

CREATE TRIGGER limit_bus_search_history AFTER INSERT ON bus_search_history BEGIN
            DELETE FROM bus_search_history
            WHERE history_key IN (
              SELECT history_key FROM bus_search_history
              ORDER BY searched_at DESC, rowid DESC LIMIT -1 OFFSET 8
            );
          END;

CREATE TRIGGER preserve_ferry_identity BEFORE UPDATE OF id, operator_id, route_id, direction_id ON ferry_favorites BEGIN
            SELECT RAISE(ABORT, 'Ferry favorite identity is immutable');
          END;

CREATE TRIGGER preserve_pinned_bus_id BEFORE UPDATE OF id ON bus_favorites
          WHEN NEW.id <> OLD.id AND EXISTS (SELECT 1 FROM home_transport_pins WHERE bus_id = OLD.id) BEGIN
            SELECT RAISE(ABORT, 'Cannot change a pinned bus identity');
          END;

CREATE TRIGGER preserve_pinned_gmb_id BEFORE UPDATE OF id ON gmb_favorites
          WHEN NEW.id <> OLD.id AND EXISTS (SELECT 1 FROM home_transport_pins WHERE gmb_id = OLD.id) BEGIN
            SELECT RAISE(ABORT, 'Cannot change a pinned minibus identity');
          END;

CREATE TRIGGER preserve_pinned_railway_identity BEFORE UPDATE OF mode, line_id, station_id, direction_id ON railway_favorites
          WHEN (NEW.mode <> OLD.mode OR NEW.line_id <> OLD.line_id OR NEW.station_id <> OLD.station_id OR NEW.direction_id <> OLD.direction_id)
            AND EXISTS (SELECT 1 FROM home_transport_pins WHERE mode = OLD.mode AND line_id = OLD.line_id AND station_id = OLD.station_id AND direction_id = OLD.direction_id) BEGIN
            SELECT RAISE(ABORT, 'Cannot change a pinned railway identity');
          END;

CREATE TRIGGER preserve_tram_identity BEFORE UPDATE OF id, stop_id, boarding_key ON tram_favorites BEGIN
            SELECT RAISE(ABORT, 'Tram favorite identity is immutable');
          END;

CREATE TRIGGER remove_home_bus_pin AFTER DELETE ON bus_favorites BEGIN
            DELETE FROM home_transport_pins WHERE bus_id = OLD.id;
          END;

CREATE TRIGGER remove_home_ferry_pin AFTER DELETE ON ferry_favorites BEGIN
            DELETE FROM home_transport_pins WHERE ferry_id = OLD.id;
          END;

CREATE TRIGGER remove_home_gmb_pin AFTER DELETE ON gmb_favorites BEGIN
            DELETE FROM home_transport_pins WHERE gmb_id = OLD.id;
          END;

CREATE TRIGGER remove_home_railway_pin AFTER DELETE ON railway_favorites BEGIN
            DELETE FROM home_transport_pins WHERE mode = OLD.mode AND line_id = OLD.line_id AND station_id = OLD.station_id AND direction_id = OLD.direction_id;
          END;

CREATE TRIGGER remove_home_tram_pin AFTER DELETE ON tram_favorites BEGIN
            DELETE FROM home_transport_pins WHERE tram_id = OLD.id;
          END;

CREATE TRIGGER require_home_pin_reinsert BEFORE UPDATE ON home_transport_pins BEGIN
            SELECT RAISE(ABORT, 'Replace home pins to change them');
          END;

CREATE TRIGGER require_home_pin_target BEFORE INSERT ON home_transport_pins
          WHEN (NEW.mode = 'bus' AND NOT EXISTS (SELECT 1 FROM bus_favorites WHERE id = NEW.bus_id))
            OR (NEW.mode = 'ferry' AND NOT EXISTS (SELECT 1 FROM ferry_favorites WHERE id = NEW.ferry_id))
            OR (NEW.mode = 'tram' AND NOT EXISTS (SELECT 1 FROM tram_favorites WHERE id = NEW.tram_id))
            OR (NEW.mode = 'gmb' AND NOT EXISTS (SELECT 1 FROM gmb_favorites WHERE id = NEW.gmb_id))
            OR (NEW.mode IN ('mtr', 'light_rail') AND NOT EXISTS (
              SELECT 1 FROM railway_favorites WHERE mode = NEW.mode AND line_id = NEW.line_id AND station_id = NEW.station_id AND direction_id = NEW.direction_id
            ))
          BEGIN
            SELECT RAISE(ABORT, 'Missing home pin target');
          END;
PRAGMA user_version=15;
