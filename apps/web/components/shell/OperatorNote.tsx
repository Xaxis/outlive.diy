import { operator } from '@/lib/operator.ts'

/**
 * "This copy is run by …", on a self-hosted copy and nowhere else: the
 * sentence that keeps a reader from thinking outlive.diy holds their account
 * when somebody else does. Renders nothing in outlive.diy's own build.
 */
export function OperatorNote({ className }: { className?: string }) {
  if (!operator) return null
  return (
    <p className={className}>
      This copy is run by {operator.name}, not by outlive.diy, and its account service and database
      are theirs.
      {operator.contact ? (
        <>
          {' '}
          To reach them:{' '}
          {operator.contactHref ? (
            <a href={operator.contactHref} className="link" rel="noreferrer">
              {operator.contact}
            </a>
          ) : (
            operator.contact
          )}
          .
        </>
      ) : null}
    </p>
  )
}
