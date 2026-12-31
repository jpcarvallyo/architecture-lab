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
            The design changed after the last public run, or a result no longer has its snapshot. Run the tests again, or submit the current results as they are.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" data-testid="submit-as-is" onClick={onSubmitAsIs}>
            Submit as is
          </Button>
          <Button data-testid="submit-run-then-submit" onClick={onRunThenSubmit}>
            Run all tests, then submit
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
