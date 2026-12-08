import Navigation from "./Navigation";
import React, { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router";
import { Container, Spinner, Row, Col } from "react-bootstrap";
import { BrowserSolidLdoProvider, useSolidAuth } from "@ldo/solid-react";
import Footer from "./Footer";

function LayoutContent() {
  const { ranInitialAuthCheck } = useSolidAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [routerReady, setRouterReady] = useState(false);

  if (location.search === "?reset=true") {
    console.log("Resetting authentication session");

    const currentSession = localStorage.getItem(
      "solidClientAuthn:currentSession",
    );

    if (currentSession) {
      localStorage.removeItem(
        `solidClientAuthenticationUser:${currentSession}`,
      );
      console.log(`Deleted user session data for: ${currentSession}`);
    }

    localStorage.removeItem("solidClientAuthn:currentSession");
    console.log("Deleted current session key");
  }

  // Sync React Router with the URL restored by ldo/solid-react.
  // solid-react calls handleIncomingRedirect() and then uses window.history.replaceState
  // to restore PRE_REDIRECT_URI. replaceState doesn't notify React Router, so we realign
  // the router once after ranInitialAuthCheck completes to avoid rendering children on
  // a stale route.
  useEffect(() => {
    if (!ranInitialAuthCheck) return;
    const target = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const current = `${location.pathname}${location.search}${location.hash}`;
    if (target !== current) {
      navigate(target, { replace: true });
    }
    setRouterReady(true);
  }, [
    ranInitialAuthCheck,
    location.pathname,
    location.search,
    location.hash,
    navigate,
  ]);

  // If permissions have been checked and granted, and we're on the home route, redirect to /select here
  useEffect(() => {
    if (!routerReady) return;
    if (window.location.pathname !== "/") return;
    const onPermOk = () => {
      if (window.location.pathname === "/") {
        navigate("/select", { replace: true });
      }
    };
    window.addEventListener("clara:permissions-ok", onPermOk);
    return () => {
      window.removeEventListener("clara:permissions-ok", onPermOk);
    };
  }, [routerReady, navigate]);

  // Show loading while authentication is being checked, router is syncing, or while initializing Clara
  const shouldShowLoading = !ranInitialAuthCheck || !routerReady;

  return (
    <>
      <Navigation />
      <Container fluid="lg">
        {shouldShowLoading ? (
          <Row
            className="justify-content-center align-items-center"
            style={{ minHeight: "60vh" }}
          >
            <Col xs="auto" className="text-center">
              <Spinner animation="border" role="status">
                <span className="visually-hidden">Loading...</span>
              </Spinner>
              <p className="mt-3">
                {!ranInitialAuthCheck
                  ? "Checking authentication..."
                  : "Initializing Clara..."}
              </p>
            </Col>
          </Row>
        ) : (
          <Outlet />
        )}
      </Container>
      <Footer />
    </>
  );
}

export default function Layout() {
  return (
    <BrowserSolidLdoProvider>
      <LayoutContent />
    </BrowserSolidLdoProvider>
  );
}
