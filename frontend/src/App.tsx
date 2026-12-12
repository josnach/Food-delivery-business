﻿import { Link, Route, Routes } from 'react-router-dom';
import { AdminDashboard } from './pages/AdminDashboard';
import { CustomerEmailVerificationPage } from './pages/CustomerEmailVerificationPage';
import { CustomerForgotPasswordPage } from './pages/CustomerForgotPasswordPage';
import { CustomerResetPasswordPage } from './pages/CustomerResetPasswordPage';
import { CustomerAccountPage } from './pages/CustomerAccountPage';
import { HomePage } from './pages/HomePage';
import { OrderConfirmationPage } from './pages/OrderConfirmationPage';
import { OrderTrackingPage } from './pages/OrderTrackingPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/admin" element={<AdminDashboard />} />
      <Route path="/account" element={<CustomerAccountPage />} />
      <Route path="/forgot-password" element={<CustomerForgotPasswordPage />} />
      <Route path="/reset-password" element={<CustomerResetPasswordPage />} />
      <Route
        path="/verify-email"
        element={<CustomerEmailVerificationPage />}
      />
      <Route path="/order/confirmation" element={<OrderConfirmationPage />} />
      <Route path="/order/track/:token" element={<OrderTrackingPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function NotFound() {
  return (
    <main className="not-found">
      <h1>Page not found</h1>
      <Link to="/">Return to VEE'S TASTE</Link>
    </main>
  );
}
