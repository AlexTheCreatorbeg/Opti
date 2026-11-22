"use client";

// The Revise tab: tests and flashcards in one place. A test's flashcards go into its own
// deck, so getting ready for a test and studying cards every day are the same work.
// Explore has no tests, so there it is just the flashcards.

export type RevView = "tests" | "cards";

interface Props {
  view: RevView;
  onView: (v: RevView) => void;
  withTests: boolean; // School mode
  upcoming: number; // tests still to come
  tests: React.ReactNode;
  cards: React.ReactNode;
}

export default function Revise({ view, onView, withTests, upcoming, tests, cards }: Props) {
  const shown = withTests ? view : "cards";
  return (
    <div id="paneRevise" role="tabpanel" aria-labelledby="tabRevise" className="revise">
      {withTests && (
        <div className="seg revseg" role="group" aria-label="Revise">
          <button type="button" aria-pressed={shown === "tests"} onClick={() => onView("tests")}>Tests{upcoming ? <span className="revn">{upcoming}</span> : null}</button>
          <button type="button" aria-pressed={shown === "cards"} onClick={() => onView("cards")}>Flashcards</button>
        </div>
      )}
      {shown === "tests" ? tests : cards}
    </div>
  );
}
