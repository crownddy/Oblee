import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NameEditor } from "@/components/profile/NameEditor";
import { updateNameAction } from "@/lib/actions/profile";

const refresh = vi.fn();

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn(), refresh, back: vi.fn(), forward: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/lib/actions/profile", () => ({ updateNameAction: vi.fn() }));

const action = vi.mocked(updateNameAction);

type EditorProps = ComponentProps<typeof NameEditor>;

const baseProps: EditorProps = {
  fullName: "Ada Obi",
  email: "ada@oblee.test",
  role: "attendee",
  canChange: true,
  nextChangeAt: null,
  nextChangeLabel: null,
};

const renderEditor = (overrides: Partial<EditorProps> = {}) => render(<NameEditor {...baseProps} {...overrides} />);

const editButton = () => screen.queryByRole("button", { name: /edit name/i });
const saveButton = () => screen.getByRole("button", { name: /save name/i });
const nameInput = () => screen.getByLabelText("Your name") as HTMLInputElement;

beforeEach(() => {
  vi.clearAllMocks();
  action.mockResolvedValue({ status: "idle" });
});

afterEach(() => {
  cleanup();
});

describe("NameEditor", () => {
  it("shows the current name with an edit control when the member is eligible", () => {
    renderEditor();

    expect(screen.getByText("Ada Obi")).toBeInTheDocument();
    expect(editButton()).toBeInTheDocument();
    expect(screen.queryByText(/You can change it again/)).not.toBeInTheDocument();
  });

  it("opens a form prefilled with the current name and closes it on cancel", () => {
    renderEditor();

    fireEvent.click(editButton()!);
    expect(nameInput().value).toBe("Ada Obi");
    expect(saveButton()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument();
    expect(editButton()).toBeInTheDocument();
  });

  it("sends the typed name and closes on success", async () => {
    action.mockResolvedValue({
      status: "notice",
      message: "Your name is updated. You can change it again on 7 January 2027.",
    });
    renderEditor();

    fireEvent.click(editButton()!);
    fireEvent.change(nameInput(), { target: { value: "Ada Obi-Williams" } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument());
    expect(action).toHaveBeenCalledTimes(1);
    const data = action.mock.calls[0]![1] as FormData;
    expect(data.get("fullName")).toBe("Ada Obi-Williams");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your name is updated. You can change it again on 7 January 2027.",
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("keeps the form open and explains an invalid name", async () => {
    action.mockResolvedValue({ status: "error", message: "Enter your full name." });
    renderEditor();

    fireEvent.click(editButton()!);
    fireEvent.change(nameInput(), { target: { value: " " } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Enter your full name."));
    expect(nameInput()).toBeInTheDocument();
  });

  it("closes the form and shows when the name can change again when the server blocks it", async () => {
    action.mockResolvedValue({ status: "blocked", nextChangeLabel: "7 January 2027" });
    renderEditor();

    fireEvent.click(editButton()!);
    fireEvent.change(nameInput(), { target: { value: "Ada New" } });
    fireEvent.click(saveButton());

    await waitFor(() => expect(screen.queryByLabelText("Your name")).not.toBeInTheDocument());
    expect(screen.getByText(/You can change it again on 7 January 2027/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(editButton()).not.toBeInTheDocument();
  });

  it("shows the next allowed date instead of the edit control while restricted", () => {
    renderEditor({
      canChange: false,
      nextChangeAt: "2027-01-07T10:00:00+00:00",
      nextChangeLabel: "7 January 2027",
    });

    expect(screen.getByText("Ada Obi")).toBeInTheDocument();
    expect(editButton()).not.toBeInTheDocument();
    expect(screen.getByText(/You can change it again on 7 January 2027/)).toBeInTheDocument();
    expect(screen.getByText(/once every 30\s*days/)).toBeInTheDocument();
  });

  it("picks the edit control up again once the window has passed while the page is open", async () => {
    renderEditor({
      canChange: false,
      nextChangeAt: new Date(Date.now() - 1000).toISOString(),
      nextChangeLabel: "7 January 2027",
    });

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });
});
