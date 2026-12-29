import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Composer } from "zanni-react";
import fixture from "../fixtures/composer-modes.json";

describe("Composer modes (fixtures/composer-modes.json)", () => {
  for (const row of fixture.rows) {
    it(row.name, () => {
      const submit = vi.fn();
      const { container } = render(<Composer value="some words" onChange={() => {}} onSubmit={submit} sendLabel="Send" sendGlyph="✎" {...row.props} />);
      const box = screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement;
      const form = container.querySelector("form")!;
      fireEvent.keyDown(box, { key: "Enter" });
      const enter = submit.mock.calls.length;
      fireEvent.submit(form);
      const formed = submit.mock.calls.length - enter;
      expect({
        send: screen.queryByRole("button", { name: "Send" }) !== null,
        readOnly: box.readOnly,
        dataReadonly: form.hasAttribute("data-readonly"),
        enterSubmits: enter,
        formSubmits: formed,
      }).toEqual(row.expect);
    });
  }
});
