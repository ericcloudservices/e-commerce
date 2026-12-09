"use client";

import { useEffect, useState } from "react";
import type { Product } from "../types/product";
import { getProducts } from "./api";

// Loads the catalog in the browser (the site is static files, so there is no server to fetch it ahead of time).
export function useProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    getProducts()
      .then((loaded) => {
        if (!cancelled) setProducts(loaded);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { products, failed, loading: products === null && !failed };
}
