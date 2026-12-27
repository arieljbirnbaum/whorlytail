/** Rows keyed by id. Insertion order is meaningful for cycles. */
export type Rows<Row> = Readonly<Record<string, Row>>;

export function rowsBy<Row>(
  rows: readonly Row[],
  idOf: (row: Row) => string,
): Rows<Row> {
  return Object.fromEntries(rows.map((row) => [idOf(row), row]));
}

export function withRow<Row>(rows: Rows<Row>, id: string, row: Row): Rows<Row> {
  return { ...rows, [id]: row };
}

export function rowsWhere<Row>(
  rows: Rows<Row>,
  keep: (row: Row, id: string) => boolean,
): Rows<Row> {
  return Object.fromEntries(
    Object.entries(rows).filter(([id, row]) => keep(row, id)),
  );
}

export function withoutRow<Row>(rows: Rows<Row>, id: string): Rows<Row> {
  return rowsWhere(rows, (_row, rowId) => rowId !== id);
}

export function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (
    typeof left !== "object" ||
    typeof right !== "object" ||
    left === null ||
    right === null ||
    Array.isArray(left) !== Array.isArray(right)
  ) {
    return false;
  }
  const leftEntries = Object.entries(left);
  const rightValues = new Map(Object.entries(right));
  return (
    leftEntries.length === rightValues.size &&
    leftEntries.every(
      ([key, value]) =>
        rightValues.has(key) && sameValue(value, rightValues.get(key)),
    )
  );
}
