export type TrainingEventName =
  | 'dashboard:reviewed'
  | 'modal:add-product:opened'
  | 'product:created'
  | 'stock:received'
  | 'modal:add-customer:opened'
  | 'customer:created'
  | 'sale:customer-selected'
  | 'sale:item-added'
  | 'sale:payment-step'
  | 'invoice:created'
  | 'payment:recorded';

const TRAINING_EVENT_CHANNEL = 'wbm-training-event';

export function emitTrainingEvent(name: TrainingEventName, detail?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(TRAINING_EVENT_CHANNEL, {
      detail: { ...(detail || {}), name },
    }),
  );
}

export function subscribeTrainingEvents(
  handler: (name: TrainingEventName, detail: Record<string, unknown>) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<{ name: TrainingEventName } & Record<string, unknown>>;
    if (custom?.detail?.name) {
      handler(custom.detail.name, custom.detail);
    }
  };
  window.addEventListener(TRAINING_EVENT_CHANNEL, listener);
  return () => window.removeEventListener(TRAINING_EVENT_CHANNEL, listener);
}
