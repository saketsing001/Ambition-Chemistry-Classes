import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react'

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  compact?: boolean
  wrapperClassName?: string
  children: ReactNode
}

export function Table({
  compact = false,
  wrapperClassName,
  className,
  children,
  ...rest
}: TableProps) {
  const tableClasses = [
    'amb-table',
    compact ? 'amb-table--compact' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={wrapperClassName ? `amb-table-wrap ${wrapperClassName}` : 'amb-table-wrap'}>
      <table className={tableClasses} {...rest}>
        {children}
      </table>
    </div>
  )
}

export function TableHead({ children }: { children: ReactNode }) {
  return <thead>{children}</thead>
}

export function TableBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>
}

export interface TableRowProps extends HTMLAttributes<HTMLTableRowElement> {
  clickable?: boolean
  hoverable?: boolean
  children: ReactNode
}

export function TableRow({
  clickable = false,
  hoverable = false,
  className,
  children,
  ...rest
}: TableRowProps) {
  const classes = [
    clickable ? 'amb-table-row--clickable' : '',
    hoverable ? 'amb-table-row--hover' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <tr className={classes || undefined} {...rest}>
      {children}
    </tr>
  )
}

export interface TableHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  align?: 'left' | 'right' | 'center'
  children?: ReactNode
}

export function TableHeaderCell({
  align = 'left',
  scope = 'col',
  className,
  children,
  ...rest
}: TableHeaderCellProps) {
  const alignClass =
    align === 'right' ? 'amb-cell-num' : align === 'center' ? 'amb-cell-center' : ''
  const classes = [alignClass, className ?? ''].filter(Boolean).join(' ')
  return (
    <th scope={scope} className={classes || undefined} {...rest}>
      {children}
    </th>
  )
}

export interface TableCellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  align?: 'left' | 'right' | 'center'
  numeric?: boolean
  children?: ReactNode
}

export function TableCell({
  align = 'left',
  numeric = false,
  className,
  children,
  ...rest
}: TableCellProps) {
  const alignClass =
    align === 'right' || numeric
      ? 'amb-cell-num'
      : align === 'center'
        ? 'amb-cell-center'
        : ''
  const classes = [alignClass, numeric ? 'tabular-nums' : '', className ?? '']
    .filter(Boolean)
    .join(' ')
  return (
    <td className={classes || undefined} {...rest}>
      {children}
    </td>
  )
}
