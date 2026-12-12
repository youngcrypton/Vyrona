export function isWalletCancelled(error: unknown): boolean {
  if (!error) return false
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : ''
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error)

  const lower = `${code} ${message}`.toLowerCase()
  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    lower.includes('cancellationexception') ||
    lower.includes('cancelled by user') ||
    lower.includes('canceled by user') ||
    lower.includes('user rejected') ||
    lower === 'cancelled'
  )
}
