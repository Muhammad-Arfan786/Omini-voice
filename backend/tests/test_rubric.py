import pytest
from services.rubric import RubricScores, build_department_prompt


def test_weighted_total_rounding():
    scores = RubricScores(technical_accuracy=85, clarity=90, depth=80)
    assert scores.weighted_total() == 85.0


def test_invalid_score_raises():
    with pytest.raises(ValueError):
        RubricScores(technical_accuracy=120, clarity=50, depth=50).weighted_total()


def test_department_prompt_contains_field():
    prompt = build_department_prompt("Software Engineering", "Intermediate")
    assert "Software Engineering" in prompt
    assert "40%" in prompt
