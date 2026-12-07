"""Assemble the existing consolidated installer with an explicit identity bootstrap."""
import argparse
from pathlib import Path
from uuid import UUID

parser = argparse.ArgumentParser()
parser.add_argument("--official", type=UUID, required=True)
parser.add_argument("--lab", type=UUID, required=True)
args = parser.parse_args()
if args.official == args.lab:
    parser.error("official and laboratory UUIDs must differ")

sql = Path(__file__).resolve().parents[1] / "sql"
base = (sql / "CONSOLIDATED_023_055_WITH_ADMIN_CANDIDATE.sql").read_text()
bootstrap = (sql / "BOOTSTRAP_SEPARATE_OFFICIAL_AND_LAB_CANDIDATE.sql").read_text()
marker = "-- Original administrator bootstrap, before second owner enrollment."
if base.count(marker) != 1 or not base.rstrip().endswith("COMMIT;"):
    raise SystemExit("Unexpected installer structure")
for role, value in (("official", args.official), ("lab", args.lab)):
    placeholder = f"{role} uuid := NULL"
    if bootstrap.count(placeholder) != 1:
        raise SystemExit(f"Unexpected {role} placeholder")
    bootstrap = bootstrap.replace(placeholder, f"{role} uuid := '{value}'")
print(base.split(marker, 1)[0] + bootstrap + "\nCOMMIT;")
