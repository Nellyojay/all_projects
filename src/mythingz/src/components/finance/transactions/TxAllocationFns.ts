
// This function calculates the total allocated amount from a list of allocations.
// It takes an array of objects that have an 'amount' property
// and sums up all the amounts to return the total allocated amount.
export function getTxAllocatedTotal<T extends { amount: number }>(allocations: T[]) {
  return allocations.reduce((total, allocation) => total + allocation.amount, 0);
}

// This helps to get the remainder of a transaction amount after allocations have been made.
// It can be used to determine if there is any unallocated amount left.
export function getTxAllocationRemainder<T extends { amount: number }>(
  transactionAmount: number,
  allocations: T[],
) {
  return transactionAmount - getTxAllocatedTotal(allocations);
}

// This function converts a list of items and their corresponding amounts into a format suitable for budget allocations.
// It filters out any items with an amount of 0 or less, returning only those with positive amounts.
// These are then mapped to an array of objects containing the budget item ID and the allocated amount.
// This all helps us to prepare data for budget allocation submissions or storage in a structured format.
export function toBudgetAllocations<T extends { id: number }>(
  items: T[],
  amounts: Record<number, string>,
) {
  return items.flatMap((item) => {
    const amount = Number(amounts[item.id] ?? 0);
    return amount > 0 ? [{ budgetItemId: item.id, amount }] : [];
  });
}

// This function converts a list of budget allocations
// into a record format,
// where each budget item ID is mapped to its corresponding amount as a string.
// This is useful for scenarios where
// you need to represent allocations in a key-value format,
// such as when preparing data for submission or storage.
export function toAllocationAmounts(
  allocations: { budget_item_id: number | null; amount: number }[],
) {
  return allocations.reduce<Record<number, string>>((amounts, allocation) => {
    if (allocation.budget_item_id !== null) {
      amounts[allocation.budget_item_id] = String(allocation.amount);
    }
    return amounts;
  }, {});
}

export function groupTxAllocationsByBudgetItem<T extends { budget_item_id: number }>(
  allocations: T[],
) {
  return allocations.reduce<Record<number, T[]>>((grouped, allocation) => {
    (grouped[allocation.budget_item_id] ??= []).push(allocation);
    return grouped;
  }, {});
}