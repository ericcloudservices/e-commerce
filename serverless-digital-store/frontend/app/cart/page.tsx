"use client";

import Link from "next/link";
import { useCart } from "../context/CartContext";
import { formatPrice } from "../lib/format";

export default function CartPage() {
  const { items, totalCents, syncing, error, removeFromCart } = useCart();
  const currency = items[0]?.currency ?? "usd";

  return (
    <main className="mx-auto max-w-5xl px-6 py-12 sm:py-16">
      <h1 className="text-4xl font-bold text-gray-900">Your Cart</h1>
      <p className="mt-3 text-gray-600">
        Review your items before checkout.
      </p>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {items.length === 0 ? (
        <section className="mt-10 rounded-xl border border-gray-200 bg-gray-50 px-6 py-16 text-center">
          <h2 className="text-2xl font-semibold text-gray-900">
            {syncing ? "Loading your cart…" : "Your cart is empty"}
          </h2>
          <p className="mt-3 text-gray-600">
            Browse the catalog to find something you like.
          </p>
          <Link
            href="/products"
            className="mt-7 inline-block rounded-lg bg-gray-900 px-6 py-3 font-semibold text-white hover:bg-gray-700"
          >
            Browse Products
          </Link>
        </section>
      ) : (
        <>
          <div className="mt-10 space-y-4">
            {items.map((item) => (
              <article
                key={item.id}
                className="flex flex-col gap-5 rounded-xl border border-gray-200 bg-gray-50 p-5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <Link
                    href={`/product?id=${item.id}`}
                    className="text-lg font-semibold text-gray-900 hover:text-gray-600"
                  >
                    {item.name}
                  </Link>
                  <p className="mt-2 text-gray-600">
                    {formatPrice(item.priceCents, item.currency)}
                  </p>
                </div>

                <button
                  onClick={() => void removeFromCart(item.id)}
                  className="text-sm text-gray-600 underline hover:text-gray-900"
                >
                  Remove
                </button>
              </article>
            ))}
          </div>

          <section className="mt-10 rounded-xl border border-gray-200 p-6">
            <div className="flex justify-between text-gray-600">
              <span>Subtotal</span>
              <span>{formatPrice(totalCents, currency)}</span>
            </div>

            <p className="mt-2 text-sm text-gray-500">
              Digital downloads: your links are emailed after payment. You&apos;ll
              sign in at checkout if you haven&apos;t already.
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/checkout"
                className="flex-1 rounded-lg bg-gray-900 px-6 py-4 text-center font-semibold text-white hover:bg-gray-700"
              >
                Proceed to Checkout
              </Link>

              <Link
                href="/products"
                className="rounded-lg border border-gray-300 px-6 py-4 text-center font-semibold hover:border-gray-400"
              >
                Continue Shopping
              </Link>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
