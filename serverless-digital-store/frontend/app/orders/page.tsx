"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { getOrders } from "../lib/api";
import { formatPrice } from "../lib/format";
import type { Order } from "../types/product";

type Loaded = { token: string; orders: Order[] | null };

function formatDate(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function OrdersPage() {
  const { loading: authLoading, idToken, signIn } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!idToken) return;
    let cancelled = false;

    getOrders(idToken)
      .then((orders) => {
        if (!cancelled) setLoaded({ token: idToken, orders });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ token: idToken, orders: null });
      });

    return () => {
      cancelled = true;
    };
  }, [idToken]);

  if (authLoading) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-20">
        <p className="text-gray-500">Loading…</p>
      </main>
    );
  }

  if (!idToken) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-20">
        <h1 className="text-3xl font-bold text-gray-900">Your orders</h1>
        <p className="mt-4 text-gray-600">
          Sign in to see your past orders and download your purchases again.
        </p>
        <button
          onClick={() => signIn("/orders")}
          className="mt-6 rounded-lg bg-gray-900 px-6 py-3 font-semibold text-white hover:bg-gray-700"
        >
          Sign in
        </button>
      </main>
    );
  }

  const ready = loaded !== null && loaded.token === idToken;

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
      <h1 className="text-4xl font-bold text-gray-900">Your orders</h1>
      <p className="mt-3 text-gray-600">
        Every purchase you&apos;ve made, with a fresh download link for each
        file.
      </p>

      {!ready ? (
        <p className="mt-10 text-gray-500">Loading your orders…</p>
      ) : loaded.orders === null ? (
        <p role="alert" className="mt-10 text-gray-600">
          We couldn&apos;t load your orders. Please refresh this page in a
          moment.
        </p>
      ) : loaded.orders.length === 0 ? (
        <section className="mt-10 rounded-xl border border-gray-200 bg-gray-50 px-6 py-14 text-center">
          <h2 className="text-2xl font-semibold text-gray-900">
            No orders yet
          </h2>
          <p className="mt-3 text-gray-600">
            Once you buy something, it will show up here.
          </p>
          <Link
            href="/products"
            className="mt-7 inline-block rounded-lg bg-gray-900 px-6 py-3 font-semibold text-white hover:bg-gray-700"
          >
            Browse Products
          </Link>
        </section>
      ) : (
        <div className="mt-10 space-y-6">
          {loaded.orders.map((order, index) => (
            <article
              key={`${order.createdAt}-${index}`}
              className="rounded-xl border border-gray-200 bg-gray-50 p-6"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-gray-900">
                  {formatDate(order.createdAt)}
                </h2>
                <p className="text-gray-600">
                  Total {formatPrice(order.amountCents, order.currency)}
                </p>
              </div>

              <ul className="mt-5 divide-y divide-gray-200">
                {order.items.map((item, position) => (
                  <li
                    key={position}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <span className="text-gray-800">{item.name}</span>
                    <span className="flex items-center gap-4">
                      <span className="text-sm text-gray-500">
                        {formatPrice(item.priceCents, order.currency)}
                      </span>
                      <a
                        href={item.downloadUrl}
                        rel="noopener"
                        className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-700"
                      >
                        Download
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      <p className="mt-8 text-sm text-gray-500">
        Each click on Download starts a fresh file download. The download link
        itself is private, so please don&apos;t share it.
      </p>
    </main>
  );
}
