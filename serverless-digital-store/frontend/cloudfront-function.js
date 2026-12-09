// CloudFront Function (viewer request), runtime cloudfront-js-2.0.
// The static export makes products.html, cart.html, checkout.html and so on, but visitors (and Stripe and Cognito)
// use /products, /cart, /checkout, /thanks and /callback. This adds the .html for S3.
// Anything with a file extension (/images/test.png, /_next/static/...js, /thanks.html) passes through unchanged.
function handler(event) {
  var request = event.request;
  var uri = request.uri;

  if (uri === "/" || uri === "") {
    request.uri = "/index.html";
  } else if (uri.indexOf(".") === -1) {
    request.uri = uri.replace(/\/+$/, "") + ".html";
  }

  return request;
}
