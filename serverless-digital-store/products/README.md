# Adding or changing a product

1. Put the product image in `products/images/` (png or jpg, a few hundred KB).
2. Upload the download file yourself (it is never stored in git):
   `aws s3 cp MyAlbum.zip s3://DOWNLOADS_BUCKET/MyAlbum.zip --region YOUR_REGION`
3. Add or edit an entry in `products/products.json`:
   - `id`: a whole number, never reused for a different product
   - `price`: dollars, for example `4.99` (minimum `0.50`)
   - `image`: the file name from step 1
   - `file`: the exact name from step 2, or `null` for a donation (no download)
   - `active`: `false` takes it off sale (the entry stays so you can turn it back on)
4. `git add -A && git commit -m "Add MyAlbum" && git push`. The Actions tab shows the run. A bad entry stops the run
   and lists what to fix; nothing is changed until the catalog passes.

Products that exist in the store but are not in the file are left alone. To refresh the file from the live table:
`python3 scripts/sync-products.py --table TABLE --region YOUR_REGION --export`
