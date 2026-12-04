"""Read-only deterministic database inventory; run with DATABASE_* environment variables."""
import hashlib
import json
import os

import pymysql


def manifest():
    conn = pymysql.connect(
        host=os.environ["DATABASE_HOST"], port=int(os.getenv("DATABASE_PORT", "3306")),
        user=os.environ["DATABASE_USER"], password=os.environ["DATABASE_PASSWORD"],
        database=os.environ["DATABASE_NAME"], charset="utf8mb4",
    )
    result = {}
    with conn, conn.cursor() as cursor:
        cursor.execute("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")
        tables = [row[0] for row in cursor.fetchall()]
        for name in sorted(tables):
            cursor.execute("SELECT * FROM `" + name.replace("`", "``") + "`")
            rows = sorted(json.dumps(row, default=str, ensure_ascii=True) for row in cursor.fetchall())
            result[name] = {"rows": len(rows), "sha256": hashlib.sha256("\n".join(rows).encode()).hexdigest()}
    return result


if __name__ == "__main__":
    print(json.dumps(manifest(), indent=2, sort_keys=True))
