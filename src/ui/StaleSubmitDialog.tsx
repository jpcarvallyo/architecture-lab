import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function StaleSubmitDialog({
  open,
  onOpenChange,
  onRunThenSubmit,
  onSubmitAsIs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRunThenSubmit: () => void;
  onSubmitAsIs: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="stale-submit-dialog">
        <DialogHeader>
          <DialogTitle>Public results are out of date</DialogTitle>
          <DialogDescription>
            The design changed after the last public run, or a saved result is missing its engine identity. Submission reruns the public tests for the current design before grading.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" data-testid="submit-as-is" onClick={onSubmitAsIs}>
            Submit after rerun
          </Button>
          <Button data-testid="submit-run-then-submit" onClick={onRunThenSubmit}>
            Run all tests, then submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
