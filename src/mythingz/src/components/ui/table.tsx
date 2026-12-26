import type { ReactNode } from 'react';

export type TableRow = {
  key: string | number;
  cells: ReactNode[];
  className?: string;
};

type TableProps = {
  headers: ReactNode[];
  rows: TableRow[];
  className?: string;
  rowHeaderColumn?: number;
};

export function Table({
  headers,
  rows,
  className,
  rowHeaderColumn,
}: TableProps) {
  return (
    <table className={className}>
      <thead>
        <tr>
          {headers.map((header, index) => (
            <th key={index} scope="col">{header}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={row.className}>
            {row.cells.map((cell, index) => (
              rowHeaderColumn === index
                ? <th key={index} scope="row">{cell}</th>
                : <td key={index}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}