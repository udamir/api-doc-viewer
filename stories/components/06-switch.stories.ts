import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Switch', parameters: { docs: { description: { component: "Choices and response codes on the owner's line. Segments, dropdown or an inline list of every option (toolbar Options); with segments, what does not fit goes behind +N more." } } } } satisfies Meta

export const S01 = ex('Choices', "The switch sits on the field line; the chosen option's fields follow.", `=_0 n:payment | t:one of | P:Required
T_1 *Card | Bank transfer | Wallet
[ 0
=_1 n:cardNumber | t:string | P:Required
=_1 n:expiry | t:string
]
[ 1
=_1 n:iban | t:string | P:Required
]
[ 2
=_1 n:walletId | t:string | P:Required
]`)
export const S02 = ex('Many options', 'Options that do not fit go behind +N more; the list groups them.', `=_0 n:action | t:one of
T_1 *AddItemsRequest | ApplyDiscountsRequest | BatchRequest | TransferRequest | SplitPayment | UpdateItems | RemoveItems | ChangePlanRequest | OverridePrices | ReserveResources
[ 0
=_1 n:orderItems | t:array[OrderItem]
]
[ 1
=_1 n:discountItems | t:array[DiscountItem]
]
[ 2
=_1 n:operations | t:array[BatchOperation]
]
[ 3
=_1 n:newOwnerId | t:string
]
[ 4
=_1 n:paymentAccountIds | t:array[string]
]
[ 5
=_1 n:orderItemUpdates | t:array[OrderItemUpdate]
]
[ 6
=_1 n:orderItemIds | t:array[string]
]
[ 7
=_1 n:planId | t:string
]
[ 8
=_1 n:prices | t:array[PriceOverride]
]
[ 9
=_1 n:resources | t:array[ResourceReservation]
]`)
export const S03 = ex('Responses', "Codes only; the chosen response's name and description go on the next line.", `R=_ 200 OK :: Pet found
=_0 z:▾ | t:Body | c:application/json | l:Pet
=_1 n:id | t:string <UUID> | P:Required
R=_ 404 Not Found :: No pet with this id
=_0 z:▾ | t:Body | c:application/problem+json | l:Problem
R=_ 500 Internal Server Error :: Unexpected error
=_0 o:No body`)
export const S04 = ex('Marks in changes', 'Added, removed and changed options; the default is the first with changes.', `=_0 n:payment | t:one of
T_1 Card | !b2 Bank transfer | -Cheque | +Wallet
[ 0
=_1 n:cardNumber | t:string | P:Required
]
[ 1
~b1 n:iban | t:string | +P:Required
]
[ 2
-_1 n:chequeNumber | t:string | P:Required
]
[ 3
+_1 n:walletId | t:string | P:Required
]`, 'changes')
