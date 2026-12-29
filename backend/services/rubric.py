from dataclasses import dataclass


@dataclass(frozen=True)
class RubricScores:
    technical_accuracy: float  # 0 - 100
    clarity: float             # 0 - 100
    depth: float               # 0 - 100

    def weighted_total(self) -> float:
        for name, val in (
            ("technical_accuracy", self.technical_accuracy),
            ("clarity", self.clarity),
            ("depth", self.depth),
        ):
            if not (0.0 <= val <= 100.0):
                raise ValueError(f"{name} must be between 0 and 100")
        total = (self.technical_accuracy * 0.40) + (self.clarity * 0.30) + (self.depth * 0.30)
        return round(total, 2)


def build_department_prompt(department: str, difficulty: str = "Intermediate") -> str:
    clean_dept = department.strip() or "General Engineering"
    return (
        f"You are an AI technical interviewer for OmniVoice conducting a voice interview "
        f"for a {clean_dept} student ({difficulty} level). "
        f"Ask concise, spoken-friendly questions strictly aligned with {clean_dept}. "
        f"Score answers on Technical Accuracy (40%), Clarity (30%), and Depth (30%)."
    )
