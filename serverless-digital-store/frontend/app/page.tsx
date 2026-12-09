"use client";

import Link from "next/link";
import ProductCard from "./components/ProductCard";
import { useProducts } from "./lib/useProducts";

export default function Home() {
  const { products, failed, loading } = useProducts();

  return (
    <main>
      <section className="border-b border-gray-100">
        <div className="mx-auto max-w-7xl px-6 py-24 sm:py-32">
          <p className="text-sm uppercase tracking-[0.25em] text-gray-500">
            Welcome to My Store
          </p>

          <h1 className="mt-5 max-w-3xl text-5xl font-bold leading-tight text-gray-900 sm:text-7xl">
            Your store. Your products. Your platform.
          </h1>

          <p className="mt-6 max-w-xl text-lg leading-8 text-gray-600">
            Discover the collection and find something you love.
          </p>

          <Link
            href="/products"
            className="mt-9 inline-block rounded-lg bg-gray-900 px-7 py-4 font-semibold text-white hover:bg-gray-700"
          >
            Shop All Products
          </Link>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-6 py-16 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm uppercase tracking-widest text-gray-500">
              Explore
            </p>
            <h2 className="mt-2 text-3xl font-bold text-gray-900">
              Featured Products
            </h2>
          </div>

          <Link
            href="/products"
            className="text-sm text-gray-700 hover:text-gray-900"
          >
            View all →
          </Link>
        </div>

        {loading ? (
          <p className="mt-8 text-gray-500">Loading products…</p>
        ) : failed ? (
          <p className="mt-8 text-gray-600">
            Products are temporarily unavailable. Please refresh the page in a
            moment.
          </p>
        ) : products && products.length > 0 ? (
          <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.slice(0, 3).map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <p className="mt-8 text-gray-600">
            No products are available yet.
          </p>
        )}
      </section>

      <section className="border-t border-gray-100">
        <div className="mx-auto max-w-7xl px-6 py-12 text-sm text-gray-500">
          My Store
        </div>
      </section>
    </main>
  );
}
