import { useGT } from "gt-react";
import { use } from "react";
import { MessageSquarePlusIcon, CornerUpLeftIcon, MessagesSquareIcon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { QuoteContext, type QuoteActions } from "./quoteActions";
import { useWorkspaceText } from "./preferences";

export function QuoteDestinations({
  create: onAskInSideChat,
  tooLong,
  sendToDraft,
}: {
  create: QuoteActions["create"];
  tooLong: boolean;
  sendToDraft: (insert: QuoteActions["create"]) => void;
}) {
  const gt = useGT();
  const copy = useWorkspaceText();
  const quotes = use(QuoteContext);
  return (
    <>
      {quotes?.main ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={tooLong}
          onClick={() => sendToDraft(quotes.main)}
        >
          <CornerUpLeftIcon aria-hidden="true" />
          {copy.citeMain}
        </Button>
      ) : null}
      {quotes?.current ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={tooLong}
          onClick={() => sendToDraft(quotes.current)}
        >
          <MessagesSquareIcon aria-hidden="true" />
          {copy.askCurrent}
        </Button>
      ) : null}
      {onAskInSideChat ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={tooLong}
          onClick={() => sendToDraft(onAskInSideChat)}
        >
          {quotes?.current ? (
            <MessageSquarePlusIcon aria-hidden="true" />
          ) : (
            <MessagesSquareIcon aria-hidden="true" />
          )}
          {quotes?.current ? copy.askNew : gt`Ask in side chat`}
        </Button>
      ) : null}
    </>
  );
}
