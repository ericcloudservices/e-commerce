"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";
import { createStripeSession } from "../lib/api";
import { formatPrice } from "../lib/format";

function isStripeUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith("stripe.com");
  } catch {
    return false;
  }
}

export default function CheckoutPage() {
  const { items, totalCents, syncing } = useCart();
  const { loading: authLoading, email, idToken, signIn } = useAuth();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currency = items[0]?.currency ?? "usd";

  async function handlePay() {
    if (!idToken) return;
    setStarting(true);
    setError(null);

    try {
      const url = await createStripeSession(idToken);

      if (!isStripeUrl(url)) {
        throw new Error("The payment page address was not valid.");
      }

      window.location.href = url; // off to Stripe's payment page
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "We couldn't start the payment. Please try again."
      );
      setStarting(false);
    }
  }

  if (authLoading || syncing) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-gray-500">Loading…</p>
      </main>
    );
  }

  if (items.length === 0) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-20">
        <h1 className="text-3xl font-bold text-gray-900">
          Nothing to check out
        </h1>
        <p className="mt-4 text-gray-600">
          Your cart is empty. Add products before continuing.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-block rounded-lg bg-gray-900 px-6 py-3 font-semibold text-white"
        >
          Browse Products
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
      <h1 className="text-4xl font-bold text-gray-900">Checkout</h1>

      <section className="mt-8 rounded-xl border border-gray-200 bg-gray-50 p-6">
        <h2 className="text-xl font-semibold text-gray-900">
          Order Summary
        </h2>

        <div className="mt-5 space-y-4">
          {items.map((item) => (
            <div
              key={item.id}
              className="flex justify-between gap-4 text-sm"
            >
              <span className="text-gray-700">{item.name}</span>
              <span className="text-gray-900">
                {formatPrice(item.priceCents, item.currency)}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex justify-between border-t border-gray-200 pt-5 font-semibold">
          <span className="text-gray-700">Total</span>
          <span className="text-gray-900">
            {formatPrice(totalCents, currency)}
          </span>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-gray-200 p-6">
        <h2 className="text-xl font-semibold text-gray-900">
          Payment
        </h2>

        {idToken ? (
          <>
            <p className="mt-3 leading-7 text-gray-600">
              Payment is handled on Stripe&apos;s secure page. Your download
              links will be emailed to {email ?? "your account email"} after
              payment.
            </p>

            <button
              onClick={handlePay}
              disabled={starting}
              className="mt-6 w-full rounded-lg bg-gray-900 px-6 py-4 font-semibold text-white hover:bg-gray-700 disabled:opacity-60"
            >
              {starting ? "Opening secure payment…" : "Pay with card"}
            </button>
          </>
        ) : (
          <>
            <p className="mt-3 leading-7 text-gray-600">
              Sign in to pay. Your download links are emailed to the address on
              your account, and your cart comes with you.
            </p>

            <button
              onClick={() => signIn("/checkout")}
              className="mt-6 w-full rounded-lg bg-gray-900 px-6 py-4 font-semibold text-white hover:bg-gray-700"
            >
              Sign in to continue
            </button>
          </>
        )}

        {error && (
          <p role="alert" className="mt-4 text-sm text-red-600">
            {error}
          </p>
        )}

        <Link
          href="/cart"
          className="mt-4 block text-center text-sm text-gray-600 underline hover:text-gray-900"
        >
          Return to Cart
        </Link>
      </section>
    </main>
  );
}
