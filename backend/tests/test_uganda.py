import unittest

from app import uganda


class MinistryCalendarTests(unittest.TestCase):
    def test_three_terms_in_order(self):
        terms = uganda.ministry_terms(2027)
        self.assertEqual([term["name"] for term in terms], ["Term I", "Term II", "Term III"])
        self.assertEqual(terms[0], {"name": "Term I", "startsOn": "2027-02-02", "endsOn": "2027-05-18"})
        self.assertEqual(terms[2]["endsOn"], "2027-12-04")

    def test_terms_do_not_overlap(self):
        terms = uganda.ministry_terms(2026)
        for earlier, later in zip(terms, terms[1:]):
            self.assertLess(earlier["endsOn"], later["startsOn"])


class PleDivisionTests(unittest.TestCase):
    def test_division_bands(self):
        self.assertEqual(uganda.ple_division(4)["label"], "Division 1")
        self.assertEqual(uganda.ple_division(12)["label"], "Division 1")
        self.assertEqual(uganda.ple_division(13)["label"], "Division 2")
        self.assertEqual(uganda.ple_division(30)["label"], "Division 4")
        self.assertEqual(uganda.ple_division(35)["division"], "U")

    def test_out_of_range_is_ungraded(self):
        for value in (3, 37, float("nan")):
            self.assertEqual(uganda.ple_division(value)["division"], "U")


class GradingAndExamTests(unittest.TestCase):
    def test_default_band_lookup(self):
        self.assertEqual(uganda.grade_for_percent(83), "D1")
        self.assertEqual(uganda.grade_for_percent(57), "C6")
        self.assertEqual(uganda.grade_for_percent(41), "P8")
        self.assertEqual(uganda.grade_for_percent(12), "F9")

    def test_national_exam_cycles(self):
        self.assertEqual(uganda.national_exam_for_class("P.7")["exam"], "PLE")
        self.assertEqual(uganda.national_exam_for_class("P7")["exam"], "PLE")
        self.assertEqual(uganda.national_exam_for_class("s.4")["exam"], "UCE")
        self.assertIsNone(uganda.national_exam_for_class("S.5"))


if __name__ == "__main__":
    unittest.main()
