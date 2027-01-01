"""The deciding parts of the build: python3 -m unittest discover -s build
Nothing but Python itself: no packages, raw downloads or network."""
import re, sys, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from fetch_city import LAYERS  # noqa: E402
from rules import SURVEYS, condominium, crown_survey, mast, tree_point, office, unit_storeys, in_city, keep_tags, mapped_outline, old_survey_usable, permit, settle_height, state_outline_wins, then_height, then_kind, then_sign, tree_over_shed, unspike  # noqa: E402
from signs import personal  # noqa: E402

PRIVATE = re.compile(r"owner|creator|editor|edited.?(by|user)|contact|phone|e-?mail|applicant|contractor|taxpayer|mailing|inspector|surveyor|staff|description|comment|project_?name", re.I)


class CityRows(unittest.TestCase):
    def test_the_city_s_rows_are_the_first_and_the_last(self):
        inside = in_city({"buildings": 10, "left_out": [31, 40]})
        self.assertEqual([r for r in range(1, 42) if inside(r)], [*range(1, 11), *range(31, 41)])

    def test_without_left_out_buildings(self):
        self.assertEqual([r for r in range(1, 42) if in_city({"buildings": 10})(r)], [*range(1, 11)])


class Condominiums(unittest.TestCase):
    def test_shops_on_the_mall_are_no_house(self):
        self.assertEqual(condominium("Condominium", 6527, 34, ["office=company", "shop=interior_decoration"]), "shop")
        self.assertEqual(condominium("Condominium (Commercial)", 13908, 56, ["amenity=restaurant"]), "shop")

    def test_the_rest_goes_by_use_and_size(self):
        self.assertEqual(condominium("Condominium (Commercial)", 9198, 70, []), "office")
        self.assertEqual(condominium("Condominium", 15633, 50, []), "apartment")
        self.assertEqual(condominium("Condominium", 1200, 20, ["office=company"]), "house")
        self.assertIsNone(condominium("Single Family", 6943, 20, []))

    def test_the_storeys_of_one_home_are_not_the_tower_s(self):
        self.assertEqual(unit_storeys("Condominium", 1.0, 76), 0)
        self.assertEqual(unit_storeys("Condominium", 2.0, 25), 2.0)
        self.assertEqual(unit_storeys("Office Building", 1.0, 76), 1.0)


class Offices(unittest.TestCase):
    def test_a_hospital_has_no_shopfronts(self):
        self.assertEqual(office("Hospital", 360000, ["amenity=clinic", "amenity=cafe"], False), "workplace")
        self.assertEqual(office("Office Building", 33916, ["amenity=townhall"], True), "workplace")

    def test_a_shopfront_needs_a_reason(self):
        self.assertEqual(office("Office Building", 20000, [], False), "workplace")
        self.assertEqual(office("Office Building", 20000, ["amenity=cafe"], False), "office")
        self.assertEqual(office("Office Building", 2400, ["office=insurance"], False), "office")
        self.assertEqual(office("Office Building", 20000, ["office=company"], False), "workplace")
        self.assertEqual(office("Office Building", 5998, [], True), "office")
        self.assertEqual(office("Medical Office", 57758, [], True), "workplace")


class RoofHeights(unittest.TestCase):
    def test_a_close_height_stays_the_city_s(self):
        self.assertEqual(settle_height(1, [1, 40.0, 2], 47.0, 5), (None, ""))
        self.assertEqual(settle_height(1, [1, 100.0, 2], 125.0, 5), (None, ""))  # over 8 ft, under 30 percent

    def test_a_far_height_is_replaced_and_the_old_one_kept(self):
        self.assertEqual(settle_height(1, [1, 20.0, 2], 45.04, 1), ([1, 45.0, 1, 20.0, 2], "fixed"))

    def test_a_missing_height_is_added(self):
        self.assertEqual(settle_height(1, None, 30.0, 5), ([1, 30.0, 5, 0, 0], "found"))

    def test_the_2024_survey_is_not_replaced(self):
        self.assertEqual(settle_height(1, [1, 20.0, 1], 45.0, 5), (None, ""))

    def test_a_tree_over_a_shed_is_no_height(self):
        self.assertTrue(tree_over_shed(1, 164, 81.9))
        self.assertFalse(tree_over_shed(1, 164, 14))
        self.assertFalse(tree_over_shed(0, 164, 81.9))   # the map says nothing of its levels: a chimney may be tall
        self.assertFalse(tree_over_shed(1, 5000, 40))    # a church or a hall

    def test_a_height_that_is_no_roof_is_left_out(self):
        self.assertEqual(settle_height(1, None, 6.0, 5), (None, ""))
        self.assertEqual(settle_height(1, None, 301.0, 5), (None, ""))

    def test_when_the_2015_survey_may_speak(self):
        self.assertTrue(old_survey_usable(1960, [1, 20.0, 2], 26.0, True))
        self.assertFalse(old_survey_usable(2016, [1, 20.0, 2], 20.0, True))  # built since
        self.assertFalse(old_survey_usable(0, None, 20.0, True))             # a new City outline
        self.assertTrue(old_survey_usable(0, None, 20.0, False))
        self.assertFalse(old_survey_usable(0, [1, 40.0, 1], 20.0, True))     # 2024 differs


class Trees(unittest.TestCase):
    def test_newest_survey_speaks(self):
        self.assertEqual(SURVEYS[crown_survey(True, True)], 2025)
        self.assertEqual(SURVEYS[crown_survey(False, True)], 2015)
        self.assertEqual(SURVEYS[crown_survey(False, False)], 0)

    def test_leaves_spread_all_ways_wires_and_roofs_do_not(self):
        self.assertTrue(tree_point(6, 4, 2))
        self.assertFalse(tree_point(9, 0.01, 0.005))     # a wire or a pole
        self.assertFalse(tree_point(8, 7, 0.02))         # a roof or a wall


class Masts(unittest.TestCase):
    def test_a_tall_thin_thing_is_no_tree(self):
        self.assertTrue(mast(140, 10))
        self.assertFalse(mast(100, 40))
        self.assertFalse(mast(30, 8))


class CityLine(unittest.TestCase):
    def test_the_state_outline_gives_way_to_the_city(self):
        self.assertTrue(state_outline_wins("51003", "51003", True, False))
        self.assertFalse(state_outline_wins("51003", "51003", True, True))
        self.assertFalse(state_outline_wins("51540", "51003", True, False))
        self.assertFalse(state_outline_wins("51003", "51003", False, False))

    def test_openstreetmap_beside_the_state(self):
        self.assertEqual(mapped_outline(1000, [(900, 950, 4)], lambda: False), ("tag", 4))
        self.assertEqual(mapped_outline(1000, [(300, 2000, 4)], lambda: False), ("drop", None))
        self.assertEqual(mapped_outline(1000, [(100, 150, 4)], lambda: False), ("drop", None))
        self.assertEqual(mapped_outline(1000, [], lambda: True), ("drop", None))
        self.assertEqual(mapped_outline(1000, [(50, 900, 4)], lambda: False), ("add", None))


class Fields(unittest.TestCase):
    def test_openstreetmap_tags(self):
        kept = keep_tags({"highway": "service", "sidewalk:left": "yes", "operator": "x", "phone": "x", "addr:street": "x", "contact:email": "x"})
        self.assertEqual(kept, {"highway": "service", "sidewalk:left": "yes"})

    def test_a_permit_keeps_no_words_anyone_wrote(self):
        row = dict(PermitType="R-BLDG", Status="ISSUE", AppliedDate=1, PermitNumber="B1", PropertyAddress="1 A St", PermitDescription="for A Person")
        self.assertEqual(permit(row), (1, "Building", "ISSUE", "B1"))
        self.assertIsNone(permit(dict(row, Status="CANCELLED")))
        self.assertIsNone(permit(dict(row, PermitType="R-SIGN")))
        self.assertIsNone(permit(dict(row, AppliedDate=None)))

    def test_no_city_layer_is_asked_for_a_private_field(self):
        for name, (_, fields, _) in LAYERS.items():
            self.assertEqual([f for f in fields.split(",") if PRIVATE.search(f)], [], name)

    def test_the_layers_of_the_weekly_refresh_name_their_fields(self):
        words = (Path(__file__).parent.parent / ".github/workflows/refresh.yml").read_text()
        asked = re.search(r'fetch_city\.py "\$RUNNER_TEMP/raw" ([a-z0-9 ]+)', words).group(1).split()
        self.assertEqual(len(asked), 16)
        for name in asked:
            self.assertNotIn("*", LAYERS[name][1], name)

    def test_what_a_building_of_1907_was(self):
        b = dict(material="brick", floors=2)
        self.assertEqual(then_kind(dict(b, use="Dry goods"), 2000), "shop")
        self.assertEqual(then_kind(dict(b, dwelling=True), 2000), "house")
        self.assertEqual(then_kind(dict(b, use="Christian Church"), 5000), "church")
        self.assertEqual(then_kind(dict(b, use="Livery"), 5000), "industrial")
        self.assertEqual(then_kind(dict(b, porch=True), 100), "porch")
        self.assertEqual(then_kind(dict(material="wood", floors=1), 200), "outbuilding")
        self.assertEqual(then_kind(dict(b, use="Chapel"), 5000), "church")
        self.assertEqual(then_kind(dict(b, use="Garage"), 3000), "industrial")
        self.assertEqual(then_kind(dict(b, use="Clothing, tailor"), 3000), "shop")

    def test_a_height_in_1907_comes_from_the_map_s_own_heights(self):
        self.assertEqual(then_height(dict(material="brick", floors=2), "shop", {2: 24}), 24)
        self.assertEqual(then_height(dict(material="wood", floors=2), "house", {2: 24}), 28)
        self.assertEqual(then_height(dict(material="brick", floors=1, as_tall_as=2), "shop", {1: 13, 2: 24}), 24)

    def test_a_spike_of_the_trace_goes_and_a_corner_stays(self):
        house = [(0, 0), (30, 0), (30, 20), (0, 20)]
        self.assertEqual(unspike(house), house)
        self.assertEqual(unspike([(0, 0), (30, 0), (33, -5), (30, 20), (0, 20)]), [(0, 0), (30, 0), (30, 20), (0, 20)])
        wedge = [(0, 0), (40, 0), (0, 30)]  # a house on a pointed lot has long sides
        self.assertEqual(unspike(wedge), wedge)

    def test_a_sign_of_1907_names_a_business(self):
        self.assertEqual(then_sign("Groceries, dwelling above", "shop"), "Groceries")
        self.assertEqual(then_sign("Vacant", "shop"), "")
        self.assertEqual(then_sign("Hardware", "workplace"), "")

    def test_a_person_s_name_is_not_a_sign(self):
        self.assertTrue(personal("Mary Smith"))
        self.assertTrue(personal("Dr. Jane Roe", "amenity=dentist"))
        self.assertFalse(personal("Smith Hardware"))


if __name__ == "__main__":
    unittest.main()
