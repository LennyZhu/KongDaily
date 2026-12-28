import type { SQLiteDatabase } from 'expo-sqlite';

// Called inside openAppDatabase's exclusive transaction. Detach ferry pins before
// dropping their parent (SQLite FK cascade), including when foreign_keys is off.
export async function migrateFerryFavorites(db: SQLiteDatabase) {
  await db.execAsync(`
    CREATE TEMP TABLE ferry_backup AS SELECT * FROM ferry_favorites;
    CREATE TEMP TABLE pin_backup AS SELECT * FROM home_transport_pins;
    DELETE FROM home_transport_pins WHERE mode='ferry';
    DROP TABLE ferry_favorites;
    CREATE TABLE ferry_favorites (
      id TEXT PRIMARY KEY NOT NULL,
      operator_id TEXT NOT NULL,
      route_id INTEGER NOT NULL,
      direction_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK ((operator_id='hkkf' AND route_id IN (1,2,3,4) AND direction_id IN ('inbound','outbound'))
        OR (operator_id IN ('star','sunFerry','fortuneFerry','coral','tsuiWah','chuenKee','discovery','pengChau','parkIsland')
          AND route_id>0 AND length(direction_id)>0 AND direction_id NOT GLOB '*[^a-z0-9-]*')),
      CHECK (id = operator_id || ':route:' || route_id || ':' || direction_id),
      UNIQUE(operator_id,route_id,direction_id)
    );
    INSERT INTO ferry_favorites SELECT id,operator_id,route_id,direction_id,created_at FROM ferry_backup;
    CREATE TRIGGER remove_home_ferry_pin AFTER DELETE ON ferry_favorites BEGIN
      DELETE FROM home_transport_pins WHERE ferry_id=OLD.id;
    END;
    CREATE TRIGGER preserve_ferry_identity BEFORE UPDATE OF id,operator_id,route_id,direction_id ON ferry_favorites BEGIN
      SELECT RAISE(ABORT,'Ferry favorite identity is immutable');
    END;
    INSERT INTO home_transport_pins SELECT * FROM pin_backup WHERE mode='ferry' ORDER BY position;
  `);
  for (const [a,b] of [['pin_backup','home_transport_pins'],['ferry_backup','ferry_favorites']]) {
    if (await db.getFirstAsync(`SELECT * FROM (SELECT * FROM ${a} EXCEPT SELECT * FROM ${b})
        UNION ALL SELECT * FROM (SELECT * FROM ${b} EXCEPT SELECT * FROM ${a}) LIMIT 1`)) throw Error('Ferry migration mismatch');
  }
  if (await db.getFirstAsync('PRAGMA foreign_key_check')) throw Error('Ferry migration foreign key failure');
  await db.execAsync('DROP TABLE ferry_backup; DROP TABLE pin_backup; PRAGMA user_version=18;');
}
