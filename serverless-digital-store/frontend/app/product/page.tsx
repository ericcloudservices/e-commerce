"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import ProductDetails from "../components/ProductDetails";
import { getProduct } from "../lib/api";
import type { Product } from "../types/product";

type Result = { id: string; product: Product | null; failed: boolean };

function Message({ title, text, link }: { title: string; text: string; link?: boolean }) {
  return (
    <main className="mx-auto max-w-7xl px-6 py-20">
      <h1 className="text-3xl font-bold text-gray-900">{title}</h1>
      <p className="mt-4 text-gray-600">{text}</p>
      {link && (
        <Link
          href="/products"
          className="mt-6 inline-block text-gray-900 underline"
        >
          Browse Products
        </Link>
      )}
    </main>
  );
}

function ProductContent() {
  const id = useSearchParams().get("id");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;

    getProduct(id)
      .then((product) => {
        if (!cancelled) setResult({ id, product, failed: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ id, product: null, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (!id) {
    return (
      <Message
        title="Product Not Found"
        text="This product doesn't exist in the current catalog."
        link
      />
    );
  }

  if (!result || result.id !== id) {
    return <Message title="Loading…" text="" />;
  }

  if (result.failed) {
    return (
      <Message
        title="Couldn't Load Product"
        text="Please refresh this page in a moment."
        link
      />
    );
  }

  if (!result.product) {
    return (
      <Message
        title="Product Not Found"
        text="This product doesn't exist in the current catalog."
        link
      />
    );
  }

  return <ProductDetails product={result.product} />;
}

// useSearchParams needs a Suspense boundary when the site is exported as static files
export default function ProductPage() {
  return (
    <Suspense fallback={<Message title="Loading…" text="" />}>
      <ProductContent />
    </Suspense>
  );
}
