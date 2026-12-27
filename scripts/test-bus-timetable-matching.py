"""Offline checks for the timetable compiler. No source downloads required."""
import runpy
import unittest
from pathlib import Path

compiler = runpy.run_path(str(Path(__file__).with_name('build-bus-timetables.py')))
match = compiler['match_proof']


class StopProof(unittest.TestCase):
    def setUp(self):
        self.stops = [(i, str(i), name, '', 22.3, 114.2)
                      for i, name in enumerate(['甲', '乙', '丙', '乙', '丁'], 1)]
        self.visits = [dict(STOP_ID=s[1], STOP_NAMEC=s[2], STOP_NAMEE='') for s in self.stops]
        self.geo = {s[1]: s[4:] for s in self.stops}
        self.visits[2]['STOP_NAMEC'] = '丙總站'
        self.evidence = {('citybus', '3', '3', '丙', '丙總站'): 0}

    def proof(self, source='citybus'):
        return match(source, self.stops, self.visits, self.geo, self.evidence)

    def test_exact_identity_and_label(self):
        self.assertEqual(self.proof(), 'stopEvidence')
        self.assertIsNone(self.proof('kmbLwb'))
        self.visits[2]['STOP_NAMEC'] = '丙站'
        self.assertIsNone(self.proof())
        self.visits[2]['STOP_NAMEC'] = '丙總站'
        self.visits[2]['STOP_ID'] = '4'
        self.assertIsNone(self.proof())

    def test_missing_or_moved_coordinate(self):
        self.geo['3'] = (22.301, 114.2)
        self.assertIsNone(self.proof())
        del self.geo['3']
        self.assertIsNone(self.proof())

    def test_repeated_visits_and_order(self):
        self.visits[2]['STOP_NAMEC'] = '丙'
        self.assertEqual(self.proof(), 'baseline')
        self.visits[1], self.visits[2] = self.visits[2], self.visits[1]
        self.assertIsNone(self.proof())
        self.visits.pop(1)
        self.assertIsNone(self.proof())

    def test_evidence_alone_cannot_prove_path(self):
        for s, v in zip(self.stops, self.visits):
            v['STOP_NAMEC'] = s[2] + '站'
            self.evidence['citybus', s[1], v['STOP_ID'], s[2], v['STOP_NAMEC']] = 0
        self.assertIsNone(self.proof())


if __name__ == '__main__':
    unittest.main()
