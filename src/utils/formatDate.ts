export const formattedDate = (dateString: string | null | undefined): string => {
  if (!dateString) {
    return 'No date';
  }
  const date = new Date(dateString);
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

export const formattedDateTime = (dateString: string | null | undefined): string => {
  if (!dateString) {
    return 'No date and time';
  }
  const date = new Date(dateString);
  return date.toLocaleString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}