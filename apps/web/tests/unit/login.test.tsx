import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
const login = vi.fn();
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ login, user: null }) }));
import LoginPage from "@/app/login/page";

describe("login form", () => {
  it("validates before calling the API", async () => {
    render(<LoginPage />);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter a valid email")).toBeInTheDocument();
    expect(login).not.toHaveBeenCalled();
  });
  it("demo buttons fill credentials and submit; server error is shown", async () => {
    login.mockRejectedValueOnce(new Error("Invalid email or password"));
    render(<LoginPage />);
    await userEvent.click(screen.getByRole("button", { name: "Claims officer" }));
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(login).toHaveBeenCalledWith("kavya.claims@demo.insurecore.test", "InsureCore@2026");
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });
});
