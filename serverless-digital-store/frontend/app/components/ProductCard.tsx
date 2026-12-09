import Link from "next/link";
import { formatPrice } from "../lib/format";
import type { Product } from "../types/product";
import ProductImage from "./ProductImage";

export default function ProductCard({
  product,
}: {
  product: Product;
}) {
  const href = `/product?id=${product.id}`;

  return (
    <article className="flex flex-col rounded-xl border border-gray-200 bg-gray-50 p-6">
      <Link
        href={href}
        aria-label={`View ${product.name}`}
        className="flex h-48 items-center justify-center overflow-hidden rounded-lg bg-gray-100 transition hover:bg-gray-200"
      >
        <ProductImage product={product} />
      </Link>

      <Link href={href}>
        <h2 className="mt-5 text-xl font-semibold text-gray-900 hover:text-gray-600">
          {product.name}
        </h2>
      </Link>

      <p className="mt-2 flex-1 text-sm leading-6 text-gray-600">
        {product.description}
      </p>

      <p className="mt-4 text-lg font-semibold text-gray-900">
        {formatPrice(product.priceCents, product.currency)}
      </p>

      <Link
        href={href}
        className="mt-5 rounded-lg bg-gray-900 px-4 py-3 text-center font-semibold text-white hover:bg-gray-700"
      >
        View Product
      </Link>
    </article>
  );
}
