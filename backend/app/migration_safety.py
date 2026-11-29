from collections.abc import Sequence
from typing import Any

PROTECTED_SCHEMAS = frozenset({"auth", "storage", "realtime", "supabase"})
PROTECTED_PREFIXES = tuple(f"{schema}." for schema in PROTECTED_SCHEMAS)


def reject_protected_tables(
    context: Any, revision: Any, directives: Sequence[Any]
) -> None:
    for migration in directives:
        for op in getattr(migration, "ops", ()):
            schema = getattr(op, "schema", None)
            table = getattr(op, "table_name", None)
            name = f"{schema}.{table}" if schema and table else table or schema
            if not name:
                continue
            if schema in PROTECTED_SCHEMAS or name.startswith(PROTECTED_PREFIXES):
                raise RuntimeError(
                    f"Refusing migration that touches Supabase-managed table {name}"
                )
