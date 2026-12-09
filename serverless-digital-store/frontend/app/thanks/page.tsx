"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";

// Stripe sends the buyer here after payment (the checkout Lambda's success_url is SITE_URL/thanks.html).
// The webhook runs outside the database network and cannot empty the cart, so the site does it here.
export default function ThanksPage() {
  const { loading, idToken } = useAuth();
  const { clearCart, ready } = useCart();
  const cleared = useRef(false);

  // Wait until the cart has finished its first load, so a slow "load cart" request can never
  // arrive after the "empty cart" request and put the old items back on screen.
  useEffect(() => {
    if (loading || !idToken || !ready || cleared.current) return;
    cleared.current = true;
    void clearCart();
  }, [loading, idToken, ready, clearCart]);

  return (
    <main className="mx-auto max-w-2xl px-6 py-20">
      <h1 className="text-4xl font-bold text-gray-900">
        Thank you for your purchase
      </h1>
      <p className="mt-5 leading-7 text-gray-600">
        Check your email. Your download links are on their way and usually
        arrive within a minute.
      </p>
      <p className="mt-3 text-gray-600">
        If nothing arrives, look in your spam folder, then contact us.
      </p>
      <Link
        href="/products"
        className="mt-8 inline-block rounded-lg bg-gray-900 px-6 py-3 font-semibold text-white hover:bg-gray-700"
      >
        Back to the store
      </Link>
    </main>
  );
}
