"use client";

import { useState } from "react";
import { IMAGE_BASE } from "../lib/config";
import type { Product } from "../types/product";

// Fills its parent box. The image path comes from the API (for example /images/test.png) and is served by CloudFront.
export default function ProductImage({ product }: { product: Product }) {
  const [failed, setFailed] = useState(false);

  if (!product.image || failed) {
    return <span className="text-sm text-gray-500">No image</span>;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`${IMAGE_BASE}${product.image}`}
      alt={product.name}
      onError={() => setFailed(true)}
      className="h-full w-full object-cover"
    />
  );
}
