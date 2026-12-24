// Loads Razorpay Checkout only when someone actually pays, and wraps it in a promise.

const SRC = "https://checkout.razorpay.com/v1/checkout.js";

export interface CheckoutResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface CheckoutOptions {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color: string };
  handler: (r: CheckoutResult) => void;
  modal: { ondismiss: () => void };
}

declare global {
  interface Window {
    Razorpay?: new (options: CheckoutOptions) => { open: () => void };
  }
}

let loading: Promise<void> | null = null;

export const loadCheckout = (): Promise<void> => {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null; // let the next attempt retry
      s.remove();
      reject(new Error("Couldn't open the payment page. Check your internet and try again."));
    };
    document.head.appendChild(s);
  });
  return loading;
};

/** Resolves with the signed result, or null when the person closes the payment window. */
export const openCheckout = (
  options: Omit<CheckoutOptions, "handler" | "modal">,
): Promise<CheckoutResult | null> =>
  new Promise((resolve, reject) => {
    if (!window.Razorpay) return reject(new Error("Couldn't open the payment page. Try again."));
    new window.Razorpay({
      ...options,
      handler: resolve,
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
