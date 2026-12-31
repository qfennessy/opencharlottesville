"""python3 -m unittest discover -s build"""
import datetime, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from timetable import READ_FOR, timetable, toward  # noqa: E402

TABLES = {
    "routes": [{"route_id": "7", "route_short_name": "7", "route_long_name": "Emmet St", "route_sort_order": "7"}],
    "trips": [{"trip_id": "a", "route_id": "7", "service_id": "w"}],
    "calendar": [{"service_id": "w", "monday": "1", "tuesday": "1", "wednesday": "1", "thursday": "1", "friday": "1", "saturday": "0", "sunday": "0", "start_date": "20261026", "end_date": "20271023"}],
    "calendar_dates": [],
    "stop_times": [{"trip_id": "a", "stop_id": s, "stop_sequence": n, "departure_time": t, "stop_headsign": "7 FSQ"} for s, n, t in (("2", "2", "24:05:00"), ("1", "1", "06:30:00"), ("3", "3", "24:30:00"))],
    "stops": [{"stop_id": s, "stop_name": "Stop " + s, "stop_lat": "38", "stop_lon": "-78"} for s in "123"],
}


class Timetable(unittest.TestCase):
    def test_where_a_bus_goes(self):
        self.assertEqual(toward("7 FSQ", "7"), "Fashion Square")
        self.assertEqual(toward("T DOWNTOWN", "T"), "Downtown")

    def test_times_and_days(self):
        d = timetable(TABLES.__getitem__, datetime.date.fromisoformat(READ_FOR))
        self.assertEqual(d["stops"]["1"][3], [[0, 0, 0, [390]]])
        self.assertEqual(d["stops"]["2"][3], [[0, 0, 0, [1445]]])   # after midnight stays past 24 hours
        self.assertNotIn("3", d["stops"])   # nobody boards at the last stop
        self.assertEqual((d["from"], d["to"], d["services"][0][0]), ("20261026", "20271023", "1111100"))
        self.assertTrue(d["changes"])

    def test_a_newer_file_drops_the_changes_written_by_hand(self):
        self.assertEqual(timetable(TABLES.__getitem__, datetime.date(2027, 2, 1))["changes"], [])


if __name__ == "__main__":
    unittest.main()
