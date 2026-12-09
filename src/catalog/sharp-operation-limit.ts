const MAX_SHARP_OPERATIONS = 2;

let activeOperations = 0;
const waitingOperations: Array<() => void> = [];

async function acquireOperation(): Promise<void> {
  if (activeOperations < MAX_SHARP_OPERATIONS && waitingOperations.length === 0) {
    activeOperations += 1;
    return;
  }

  await new Promise<void>((resolve) => {
    waitingOperations.push(resolve);
  });
}

function releaseOperation(): void {
  const next = waitingOperations.shift();
  if (next) {
    next();
    return;
  }

  activeOperations -= 1;
}

/**
 * Serializes access to the process-wide Sharp/libvips work budget.
 * The queue is FIFO and the permit is always released after failures.
 */
export async function withSharpOperationLimit<T>(operation: () => Promise<T>): Promise<T> {
  await acquireOperation();
  try {
    return await operation();
  } finally {
    releaseOperation();
  }
}

export { MAX_SHARP_OPERATIONS };
