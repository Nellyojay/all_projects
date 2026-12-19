import { useCallback, useState, type ReactNode } from 'react';
import { useFinanceData } from '../../../web/FinanceDataProvider';
import { TransactionReceipt } from './TransactionReceipt';
import { useModalBack } from '../../shared/ModalBackContext';
import {
  TransactionReceiptContext,
  type OpenReceipt,
  type ReceiptOnChanged,
  type ReceiptRecord,
} from './TransactionReceiptContext';

export function TransactionReceiptProvider({ children }: { children: ReactNode }) {
  const { transactions, transfers } = useFinanceData();
  const [receipt, setReceipt] = useState<{
    record: ReceiptRecord;
    onChanged?: ReceiptOnChanged;
  } | null>(null);
  const closeReceipt = useCallback(() => setReceipt(null), []);
  useModalBack(Boolean(receipt), closeReceipt);

  const openReceipt = useCallback<OpenReceipt>(async (target, onChanged) => {
    if (!Number.isSafeInteger(target.id) || target.id < 1) {
      throw new Error('A valid finance record is required to open its receipt.');
    }

    const record = target.kind === 'transfer'
      ? transfers.find((transfer) => transfer.id === target.id) ?? null
      : transactions.find((transaction) => transaction.id === target.id) ?? null;
    if (!record) throw new Error('This finance record could not be found.');

    setReceipt({ record, onChanged });
  }, [transactions, transfers]);

  return (
    <TransactionReceiptContext.Provider value={openReceipt}>
      {children}
      {receipt ? (
        <TransactionReceipt
          key={`${'from_account_id' in receipt.record ? 'transfer' : 'transaction'}:${receipt.record.id}`}
          transaction={receipt.record}
          onClose={closeReceipt}
          onChanged={receipt.onChanged}
        />
      ) : null}
    </TransactionReceiptContext.Provider>
  );
}
