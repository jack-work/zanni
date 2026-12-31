import { Button } from "../../index";
import { keepPlace } from "../lib/place";

function signIn(): void {
  keepPlace();
  window.location.reload();
}

export function SignedOut() {
  return (
    <div className="fw-signedout" role="alert">
      <p className="fw-signedout-line">Signed out: sign in again</p>
      <div className="fw-signedout-actions">
        <Button variant="outline" size="compact" onClick={signIn}>
          Reload
        </Button>
      </div>
    </div>
  );
}
