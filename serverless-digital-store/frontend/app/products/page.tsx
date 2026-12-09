"use client";

import Link from "next/link";
import ProductCard from "../components/ProductCard";
import { useProducts } from "../lib/useProducts";

export default function ProductsPage() {
  const { products, failed, loading } = useProducts();

  if (failed) {
    return (
      <main className="mx-auto max-w-7xl px-6 py-20">
        <h1 className="text-4xl font-bold text-gray-900">Products</h1>
        <p className="mt-5 text-gray-600">
          We couldn&apos;t load the catalog. Please refresh this page in a
          moment.
        </p>
        <Link
          href="/"
          className="mt-6 inline-block text-gray-900 underline"
        >
          Return home
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl px-6 py-12 sm:py-16">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-widest text-gray-500">
            The collection
          </p>
          <h1 className="mt-2 text-4xl font-bold text-gray-900">
            Our Products
          </h1>
        </div>
        {products && (
          <p className="text-sm text-gray-600">
            {products.length} {products.length === 1 ? "product" : "products"}
          </p>
        )}
      </div>

      {loading ? (
        <p className="mt-12 text-gray-500">Loading products…</p>
      ) : products && products.length === 0 ? (
        <p className="mt-12 text-gray-600">
          No products are available yet.
        </p>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products?.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </main>
  );
}
