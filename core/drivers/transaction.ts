// Transactions of engines that commit every statement unless its text starts one (Oracle, HANA)
import { maskLiterals, type SplitDialect } from '../sql/split.ts'
import type { TransactionState } from '../types/index.ts'

/** Statement that starts a transaction: until COMMIT or ROLLBACK, statements are no longer committed one by one. */
const TRANSACTION_START = /^(?:set\s+transaction|savepoint)\b/
const TRANSACTION_END = /^(?:commit|rollback)\b(?!\s+(?:work\s+)?to\b)/

export class TransactionTracker {
  /** Inside a transaction started by `set transaction` or `savepoint`; otherwise every statement commits. */
  open = false

  /** `onChange`: a transaction started (true) or ended (false), e.g. to switch the client's autocommit. */
  constructor(
    private dialect: SplitDialect,
    private onChange?: (open: boolean) => void,
  ) {}

  /** Runs one statement: a transaction its text starts is open while it runs; one it ends closes once it succeeded. */
  async run<T>(text: string, run: () => Promise<T>): Promise<T> {
    const code = maskLiterals(text, this.dialect).trim().toLowerCase()
    if (TRANSACTION_START.test(code)) this.set(true)
    const result = await run()
    if (TRANSACTION_END.test(code)) this.set(false)
    return result
  }

  get state(): TransactionState {
    return this.open ? 'open' : 'idle'
  }

  private set(open: boolean) {
    if (this.open === open) return
    this.open = open
    this.onChange?.(open)
  }
}
