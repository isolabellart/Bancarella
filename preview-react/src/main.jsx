import React, { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Routes, Route, Navigate } from "react-router-dom";
import "./index.css";
import "./admin/admin.css";
import App from "./App.jsx";
import ValuationDemo from "./admin/ValuationDemo.jsx";
import { CartProvider } from "./store/cart.jsx";
import { SettingsProvider } from "./store/settings.jsx";
import { NostrProvider } from "./providers/NostrProvider.jsx";


createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <HashRouter>
      <NostrProvider>
        <SettingsProvider>
          <CartProvider>
            <Routes>
              <Route path="/valuation-demo" element={<ValuationDemo />} />
              <Route path="/shipping-demo" element={<ValuationDemo shipping />} />
              <Route path="/*" element={<App />} />
              <Route
                path="/admin/*" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </CartProvider>
        </SettingsProvider>
      </NostrProvider>
    </HashRouter>
  </React.StrictMode>
);
