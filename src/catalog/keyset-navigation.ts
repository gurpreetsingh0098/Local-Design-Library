export type KeysetMovement = 'previous' | 'next';
export type KeysetCursorValue = string | number | Date;

export interface KeysetColumn {
  expression: string;
  order: 'asc' | 'desc';
  value: KeysetCursorValue;
  expressionValues?: readonly KeysetCursorValue[];
}

export interface KeysetPredicate {
  sql: string;
  values: KeysetCursorValue[];
}

export function buildKeysetPredicate(
  columns: readonly KeysetColumn[],
  movement: KeysetMovement,
): KeysetPredicate {
  if (columns.length === 0) {
    throw new Error('A keyset predicate requires at least one ordering column.');
  }

  const values: KeysetCursorValue[] = [];
  const branches = columns.map((_column, terminalIndex) => {
    const terms: string[] = [];

    for (let index = 0; index <= terminalIndex; index += 1) {
      const column = columns[index];
      if (!column.expression.trim()) {
        throw new Error('A keyset ordering expression cannot be empty.');
      }

      const terminal = index === terminalIndex;
      const follows = movement === 'next';
      const ascending = column.order === 'asc';
      const operator = terminal
        ? (follows === ascending ? '>' : '<')
        : '=';

      terms.push(`(${column.expression} ${operator} ?)`);
      values.push(...(column.expressionValues || []), column.value);
    }

    return `(${terms.join(' AND ')})`;
  });

  return { sql: branches.join(' OR '), values };
}

export function buildKeysetOrderBy(
  columns: readonly KeysetColumn[],
  movement: KeysetMovement,
): string {
  if (columns.length === 0) {
    throw new Error('A keyset order requires at least one ordering column.');
  }

  return columns.map((column) => {
    if (!column.expression.trim()) {
      throw new Error('A keyset ordering expression cannot be empty.');
    }
    const order = movement === 'previous'
      ? (column.order === 'asc' ? 'DESC' : 'ASC')
      : column.order.toUpperCase();
    return `${column.expression} ${order}`;
  }).join(', ');
}
