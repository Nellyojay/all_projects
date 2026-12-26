import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountBalancesApi } from '../../../../api/finance.api';
import { ScreenHeader, SectionTitle } from '../../components/shared/ScreenHeader';
import type { Json } from '../../../../types/database.types';
import { useFinanceData } from '../../web/FinanceDataProvider';
import '../../components/shared/theme.css';
import './FinanceAnalyticsPage.css';

type AccountBalanceEntry = {
  accountId: string;
  accountName: string;
  accountType: string;
  balance: number;
};

type AccountPeriodBalances = {
  accountId: string;
  accountName: string;
  accountType: string;
  opening: number | null;
  closing: number | null;
};

const money = (value: number) =>
  `UGX ${new Intl.NumberFormat('en-UG', { maximumFractionDigits: 0 }).format(value)}`;

function localMonthKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function isJsonObject(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBalanceEntries(value: Json, fieldName: string) {
  if (!value) return;
  console.log("Parseing value", value)
  if (!Array.isArray(value)) {
    return { entries: [] as AccountBalanceEntry[], error: `${fieldName} must be an array.` };
  }

  const entries: AccountBalanceEntry[] = [];
  for (const item of value) {
    if (!isJsonObject(item)
      || (typeof item.account_id !== 'number' && typeof item.account_id !== 'string')
      || typeof item.account_name !== 'string'
      || typeof item.account_type !== 'string'
      || typeof item.balance !== 'number'
      || !Number.isFinite(item.balance)) {
      return { entries: [] as AccountBalanceEntry[], error: `${fieldName} contains an invalid account balance.` };
    }
    entries.push({
      accountId: String(item.account_id),
      accountName: item.account_name,
      accountType: item.account_type,
      balance: item.balance,
    });
  }
  return { entries, error: null };
}

export default function FinanceAnalyticsPage() {
  const navigate = useNavigate();
  const { transactions, isLoading, error } = useFinanceData();
  const [selectedMonth, setSelectedMonth] = useState(() => localMonthKey(new Date()));
  const [balancePeriods, setBalancePeriods] = useState<
    Awaited<ReturnType<typeof accountBalancesApi.list>> | null
  >(null);
  const [balanceLoadError, setBalanceLoadError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void accountBalancesApi.list().then((periods) => {
      if (active) setBalancePeriods(periods);
    }).catch((loadError: unknown) => {
      console.error('Unable to load account balance reports', loadError);
      if (!active) return;
      setBalanceLoadError(loadError instanceof Error
        ? loadError.message
        : 'Could not load account balance reports.');
      setBalancePeriods([]);
    });

    return () => { active = false; };
  }, []);

  const formattedMonth = new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const report = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number);
    const periodStart = `${selectedMonth}-01`;
    const periodEnd = `${localMonthKey(new Date(year, month, 1))}-01`;
    const isInPeriod = (date: string) => date >= periodStart && date < periodEnd;
    const balancePeriod = (balancePeriods ?? []).find((period) =>
      period.period_name.trim().toLowerCase() === formattedMonth.toLowerCase());

    const monthTransactions = transactions.filter((transaction) => isInPeriod(transaction.created_at));
    const income = monthTransactions
      .filter((transaction) => transaction.kind === 'income'
        && transaction.loan_id === null && transaction.refund_of_transaction_id === null)
      .reduce((total, transaction) => total + transaction.amount, 0);
    const refunds = monthTransactions
      .filter((transaction) => transaction.kind === 'income'
        && transaction.refund_of_transaction_id !== null)
      .reduce((total, transaction) => total + transaction.amount, 0);
    const loanProceeds = monthTransactions
      .filter((transaction) => transaction.kind === 'loan_receipt' && transaction.loan_id !== null)
      .reduce((total, transaction) => total + transaction.amount, 0);
    const feesAndCharges = monthTransactions
      .filter((transaction) => transaction.category === 'Fees and charges')
      .reduce((total, transaction) => total + transaction.amount, 0)
    const expenses = monthTransactions
      .filter((transaction) => transaction.kind === 'expense' && transaction.category !== 'Fees and charges')
      .reduce((total, transaction) => total + transaction.amount, 0);
    const loanRepayments = monthTransactions
      .filter((transaction) => transaction.kind === 'loan_repayment')
      .reduce((total, transaction) => total + transaction.amount, 0);
    const totalInflows = income + refunds + loanProceeds;
    const totalOutflows = expenses + loanRepayments + feesAndCharges;

    const openingEntries = balancePeriod
      ? parseBalanceEntries(balancePeriod.opening_balance, 'Opening balances')
      : null;
    const closingEntries = balancePeriod
      ? parseBalanceEntries(balancePeriod.closing_balance, 'Closing balances')
      : null;
    const balanceError = openingEntries?.error ?? closingEntries?.error;
    const accountBalances: AccountPeriodBalances[] = [];
    const balancesByAccount = new Map<string, AccountPeriodBalances>();
    if (openingEntries) {
      for (const entry of openingEntries.entries) {
        balancesByAccount.set(entry.accountId, {
          accountId: entry.accountId,
          accountName: entry.accountName,
          accountType: entry.accountType,
          opening: entry.balance ?? null,
          closing: null,
        });
      }
    } else if (closingEntries) {
      for (const entry of closingEntries.entries) {
        const account = balancesByAccount.get(entry.accountId) ?? {
          accountId: entry.accountId,
          accountName: entry.accountName,
          accountType: entry.accountType,
          opening: null,
          closing: entry.balance ?? null,
        };
        account.closing = entry.balance;
        balancesByAccount.set(entry.accountId, account);
      }
    }
    accountBalances.push(...balancesByAccount.values());

    return {
      accountBalances,
      hasBalancePeriod: Boolean(balancePeriod),
      openingBalance: openingEntries && !balanceError
        ? openingEntries.entries.reduce((total, entry) => total + entry.balance, 0)
        : null,
      closingBalance: closingEntries && !balanceError
        ? closingEntries.entries.reduce((total, entry) => total + entry.balance, 0)
        : null,
      balanceError,
      income,
      refunds,
      loanProceeds,
      expenses,
      feesAndCharges,
      loanRepayments,
      totalInflows,
      totalOutflows,
      netCashFlow: totalInflows - totalOutflows,
    };
  }, [balancePeriods, formattedMonth, selectedMonth, transactions]);

  return (
    <div className="finance-analysis-page app-screen">
      <div className="app-scroll-content">
        <ScreenHeader
          title="Financial Analysis"
          subtitle={formattedMonth}
          action={{ label: 'Back to Finances', onPress: () => navigate('/finances') }}
        />

        <label className="finance-analysis-month-label" htmlFor="finance-analysis-month">
          REPORTING MONTH
        </label>
        <input
          id="finance-analysis-month"
          type="month"
          value={selectedMonth}
          onChange={(event) => {
            if (event.currentTarget.value) setSelectedMonth(event.currentTarget.value);
          }}
          className="finance-analysis-month"
        />

        {isLoading ? <p role="status">Loading finance data…</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        {balancePeriods === null && !balanceLoadError ? (
          <p role="status">Loading saved account balances…</p>
        ) : null}
        {balanceLoadError ? <p role="alert">{balanceLoadError}</p> : null}
        {report.balanceError ? <p role="alert">{report.balanceError}</p> : null}

        <div className="finance-analysis-summary">
          <section className="finance-analysis-stat">
            <span className="finance-analysis-stat-label">OPENING BALANCE</span>
            <strong>{report.openingBalance === null ? '—' : money(report.openingBalance)}</strong>
            <span className="finance-analysis-stat-note">At the start of {formattedMonth}</span>
          </section>
          <section className="finance-analysis-stat">
            <span className="finance-analysis-stat-label">NET CASH FLOW</span>
            <strong className={report.netCashFlow < 0 ? 'finance-analysis-negative' : ''}>
              {report.netCashFlow > 0 ? '+' : ''}{money(report.netCashFlow)}
            </strong>
            <span className="finance-analysis-stat-note">Cash received less cash spent</span>
          </section>
          <section className="finance-analysis-stat">
            <span className="finance-analysis-stat-label">CLOSING BALANCE</span>
            <strong>{report.closingBalance === null ? '—' : money(report.closingBalance)}</strong>
            <span className="finance-analysis-stat-note">At the end of {formattedMonth}</span>
          </section>
        </div>

        <SectionTitle title="CASH FLOW STATEMENT" />
        <section className="finance-analysis-panel">
          <h2 className='text-center'>Inflows</h2>
          <div className='cashflow'>
            <div className="finance-analysis-row">
              <span>Income</span><span>{money(report.income)}</span>
            </div>
            <div className="finance-analysis-row">
              <span>Refunds received</span><span>{money(report.refunds)}</span>
            </div>
            <div className="finance-analysis-row">
              <span>Loan proceeds</span><span>{money(report.loanProceeds)}</span>
            </div>
            <div className="finance-analysis-row finance-analysis-total">
              <strong>Total inflows</strong><strong>{money(report.totalInflows)}</strong>
            </div>
          </div>

          <h2 className='text-center'>Outflows</h2>
          <div className='cashflow'>
            <div className="finance-analysis-row">
              <span>Expenses</span><span>{money(report.expenses)}</span>
            </div>
            <div className="finance-analysis-row">
              <span>Fees and charges</span><span>{money(report.feesAndCharges)}</span>
            </div>
            <div className="finance-analysis-row">
              <span>Loan repayments</span><span>{money(report.loanRepayments)}</span>
            </div>
            <div className="finance-analysis-row finance-analysis-total">
              <strong>Total outflows</strong><strong>{money(report.totalOutflows)}</strong>
            </div>
          </div>
          <div className="finance-analysis-row finance-analysis-net">
            <strong>Net cash flow</strong>
            <strong>{report.netCashFlow > 0 ? '+' : ''}{money(report.netCashFlow)}</strong>
          </div>
          <p className="finance-analysis-note">
            Transfers between your own accounts are excluded from cash flow. Transfer charges are counted as expenses.
          </p>
        </section>

        <SectionTitle title="ACCOUNT BALANCES" />
        {report.accountBalances.length ? (
          <div className="finance-analysis-panel finance-analysis-table-wrap">
            <table className="finance-analysis-table">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Opening</th>
                  <th scope="col">Closing</th>
                </tr>
              </thead>
              <tbody>
                {report.accountBalances.map(({
                  accountId,
                  accountName,
                  accountType,
                  opening,
                  closing,
                }) => (
                  <tr key={accountId}>
                    <th scope="row">
                      {accountName}<span>{accountType}</span>
                    </th>
                    <td>{opening === null ? '—' : money(opening)}</td>
                    <td>{closing === null ? '—' : money(closing)}</td>
                  </tr>
                ))}
                <tr className="finance-analysis-table-total">
                  <th scope="row">All accounts</th>
                  <td>{report.openingBalance === null ? '—' : money(report.openingBalance)}</td>
                  <td>{report.closingBalance === null ? '—' : money(report.closingBalance)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="finance-analysis-panel finance-analysis-empty">
            {balanceLoadError
              ? 'Could not load the saved account balance snapshot.'
              : balancePeriods === null
                ? 'Loading account balances…'
                : report.hasBalancePeriod
                  ? 'No account balance entries were saved for this month.'
                  : `No saved account balance snapshot for ${formattedMonth}.`}
          </div>
        )}
      </div>
    </div>
  );
}
