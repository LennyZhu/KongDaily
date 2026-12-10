"""Offline importer tests using small, unaltered records from the 2026-12-08 official feeds."""
import importlib.util
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('restaurants', ROOT/'scripts/build-fehd-restaurants.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
FIXTURES = ROOT/'scripts/fixtures/restaurants'


class Restaurants(unittest.TestCase):
    def test_official_bilingual_pairs_and_ids(self):
        en = module.feed((FIXTURES/'restaurants-en.xml').read_bytes())
        zh = module.feed((FIXTURES/'restaurants-tc.xml').read_bytes())
        self.assertEqual(en[0], '2026-12-08')
        self.assertEqual(en[1].keys(), zh[1].keys())
        self.assertEqual(len(en[1]), 3)

    def test_duplicate_licence_is_rejected(self):
        payload = (FIXTURES/'restaurants-en.xml').read_bytes()
        start, end = payload.index(b'<LP>'), payload.index(b'</LP>')+len(b'</LP>')
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            module.feed(payload.replace(b'</LPS>', payload[start:end]+b'</LPS>'))

    def test_xml_entities_are_rejected(self):
        with self.assertRaisesRegex(ValueError, 'definition'):
            module.feed(b'<!DOCTYPE DATA><DATA/>')

    def test_rebuild_is_offline_repeatable_and_keeps_missing_coordinates(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            first = module.build(FIXTURES, output, '2026-12-08T11:31:00+00:00')
            data = (output/'fehd-restaurants.db').read_bytes()
            second = module.build(FIXTURES, output, '2026-12-08T11:31:00+00:00')
            self.assertEqual(first, second)
            self.assertEqual(data, (output/'fehd-restaurants.db').read_bytes())
            self.assertEqual(first['recordCount'], 3)
            self.assertEqual(first['coordinateCount'], 2)
            with sqlite3.connect(output/'fehd-restaurants.db') as db:
                self.assertEqual(db.execute('SELECT count(*) FROM restaurants WHERE latitude IS NULL').fetchone()[0], 1)

    def test_pagination_or_changed_ids_fail_before_replacing_asset(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = Path(directory)/'raw'; shutil.copytree(FIXTURES, fixture)
            (fixture/'restaurant-ids.json').write_text(json.dumps({'objectIds': [1, 999]}))
            output = Path(directory)/'out'
            with self.assertRaisesRegex(ValueError, 'Incomplete'):
                module.build(fixture, output, '2026-12-08T11:31:00+00:00')
            self.assertFalse(output.exists())


if __name__ == '__main__':
    unittest.main()
