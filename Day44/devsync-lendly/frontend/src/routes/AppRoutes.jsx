import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import LandingPage from "../pages/LandingPage";
import LoginPage from "../pages/LoginPage";
import ForgotPasswordPage from "../pages/ForgotPasswordPage";
import ResetPasswordPage from "../pages/ResetPasswordPage";
import ProductsPage from "../pages/ProductsPage"; 
import ProductDetailsPage from "../pages/ProductDetailsPage";
import PaymentPage from "../pages/PaymentPage";
import NotificationsPage from "../pages/NotificationsPage";
import RegisterPage from "../pages/RegisterPage";
import HomePage from "../pages/HomePage";
import MyRentalsPage from "../pages/MyRentalsPage";
import RentalRequestsPage from "../pages/RentalRequestsPage";
import MyListingsPage from "../pages/MyListingsPage";
import AddProductPage from "../pages/AddProductPage";
import ProfilePage from "../pages/ProfilePage";
import ProtectedRoute from "../components/ProtectedRoute";
import ModeRoute from "../components/ModeRoute";
import AdminRoute from "../components/AdminRoute";
import AdminLayout from "../pages/admin/AdminLayout";
import AdminDashboardPage from "../pages/admin/AdminDashboardPage";
import AdminClaimsPage from "../pages/admin/AdminClaimsPage";
import AdminClaimDetailPage from "../pages/admin/AdminClaimDetailPage";
import AdminPayoutsPage from "../pages/admin/AdminPayoutsPage";
import { NotificationProvider } from "../context/NotificationContext";

function AppRoutes() {
  return (
    <BrowserRouter>
      <NotificationProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/home" element={<HomePage />} />
          <Route path="/products" element={<ModeRoute allowedMode="renting"><ProductsPage /></ModeRoute>} /> 
          <Route path="/products/:productId" element={<ModeRoute allowedMode="renting"><ProductDetailsPage /></ModeRoute>} />
          <Route path="/payment" element={<ProtectedRoute><ModeRoute allowedMode="renting"><PaymentPage /></ModeRoute></ProtectedRoute>} />
          <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
          <Route path="/my-rentals" element={<ProtectedRoute><ModeRoute allowedMode="renting"><MyRentalsPage /></ModeRoute></ProtectedRoute>} />
          <Route path="/rental-requests" element={<ProtectedRoute><ModeRoute allowedMode="lending"><RentalRequestsPage /></ModeRoute></ProtectedRoute>} />
          <Route path="/my-listings" element={<ProtectedRoute><ModeRoute allowedMode="lending"><MyListingsPage /></ModeRoute></ProtectedRoute>} />
          <Route path="/add-product" element={<ProtectedRoute><ModeRoute allowedMode="lending"><AddProductPage /></ModeRoute></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<AdminDashboardPage />} />
            <Route path="claims" element={<AdminClaimsPage />} />
            <Route path="claims/:claimId" element={<AdminClaimDetailPage />} />
            <Route path="payouts" element={<AdminPayoutsPage />} />
          </Route>
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Routes>
      </NotificationProvider>
    </BrowserRouter>
  );
}
export default AppRoutes;
