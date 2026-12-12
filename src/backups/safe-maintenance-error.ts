/**
 * Translate maintenance-process failures into bounded text safe for durable
 * backup-job records and the browser-facing Settings surface.
 *
 * The child process may include host paths, mounted secret locations,
 * database details or other operational data in stderr and Error.message.
 * None of those values are suitable for persistence or display.
 */
export function safeMaintenanceFailureMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error
    && (error.code === 75 || error.code === '75')) {
    return 'Another maintenance operation is already running. Try again after it finishes.';
  }

  return 'The encrypted backup operation could not be confirmed. Check Backup & Restore before retrying.';
}
