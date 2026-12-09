"use client";

import Link from "next/link";
import { useState } from "react";
import { useCart } from "../context/CartContext";
import { formatPrice } from "../lib/format";
import type { Product } from "../types/product";
import ProductImage from "./ProductImage";

export default function ProductDetails({
  product,
}: {
  product: Product;
}) {
  const { addToCart, inCart, error } = useCart();
  const [busy, setBusy] = useState(false);

  const alreadyInCart = inCart(product.id);

  async function handleAddToCart() {
    setBusy(true);
    await addToCart(product);
    setBusy(false);
  }

  return (
    <main className="mx-auto max-w-7xl px-6 py-12 sm:py-16">
      <Link
        href="/products"
        className="text-sm text-gray-600 hover:text-gray-900"
      >
        ← Back to Products
      </Link>

      <div className="mt-8 grid gap-10 md:grid-cols-2 md:gap-16">
        <div className="flex min-h-80 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-50 md:min-h-[440px]">
          <ProductImage product={product} />
        </div>

        <div className="py-2">
          <p className="text-sm uppercase tracking-widest text-gray-500">
            My Store collection
          </p>

          <h1 className="mt-3 text-4xl font-bold text-gray-900">
            {product.name}
          </h1>

          <p className="mt-5 text-2xl font-semibold text-gray-900">
            {formatPrice(product.priceCents, product.currency)}
          </p>

          <div className="mt-8 border-t border-gray-200 pt-6">
            <h2 className="font-semibold text-gray-900">Description</h2>
            <p className="mt-3 leading-7 text-gray-600">
              {product.description}
            </p>
            <p className="mt-3 text-sm text-gray-500">
              Digital download. The link is emailed to you after payment.
            </p>
          </div>

          <button
            onClick={handleAddToCart}
            disabled={busy || alreadyInCart}
            className="mt-8 w-full rounded-lg bg-gray-900 px-6 py-4 font-semibold text-white hover:bg-gray-700 disabled:opacity-60"
          >
            {alreadyInCart ? "In your cart" : busy ? "Adding…" : "Add to Cart"}
          </button>

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {error}
            </p>
          )}

          <Link
            href="/cart"
            className="mt-3 block w-full rounded-lg border border-gray-300 px-6 py-4 text-center font-semibold text-gray-800 hover:border-gray-400"
          >
            View Cart
          </Link>
        </div>
      </div>
    </main>
  );
}
