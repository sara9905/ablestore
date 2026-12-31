"""The 94 generated designs: category|style|title|part|part|... (the 6 hand-made ones live in make_designs.py history)."""
RAW = """
Work|brutal|Meeting Survivor|THIS|MEETING|COULD HAVE|BEEN A NAP
Work|editorial|Per My Last Nap|Kindly|PER MY LAST|NAP
Work|groovy|Reply All|reply all|regret all
Work|varsity|Muted Team|PROFESSIONALLY|MUTED|SINCE MONDAY
Work|badge|Inbox Zero Hope|INBOX ZERO SOCIETY|0?|STILL HOPING
Work|checklist|Productive Day|WORKDAY|open laptop|drink coffee|do the thing
Work|dictionary|Circle Back|circle back|verb|to hope everyone forgets this ever happened.
Work|sun|Five Oclock|clocked out|in my heart
Work|status|Buffering Status|buffering
Rest|brutal|Horizontal|I AM AT MY|BEST|LYING DOWN
Rest|editorial|Professional Napper|The Fine Art|OF DOING|NOTHING
Rest|groovy|Nap Queen Era|in my|napping|era
Rest|varsity|Nap Team|ALL STATE|NAP|CHAMPIONSHIP
Rest|badge|Early Bedtime|EARLY BEDTIME CLUB|9PM|NO EXCEPTIONS
Rest|checklist|Sunday Plan|SUNDAY|wake up|snack|go back to bed
Rest|dictionary|Bedrot|recharging|noun|lying very still and calling it self care.
Rest|sun|Slow Mornings|slow mornings|no alarms
Rest|status|Low Battery|on 2%
Rest|echo|Sleepy|SLEEPY|please lower your voice
Introvert|brutal|Cancelled Plans|MY FAVORITE|PLANS ARE|CANCELLED|ONES
Introvert|editorial|Quiet Company|Lovely|TO SEE YOU|BRIEFLY
Introvert|groovy|Stay Home|staying in|is going out
Introvert|varsity|Indoor Team|VARSITY|INDOORS|UNDEFEATED
Introvert|badge|Small Talk|NO SMALL TALK|HI.|BYE.
Introvert|checklist|Party Plan|AT THE PARTY|find the dog|eat the dip|leave quietly
Introvert|dictionary|Social Battery|social battery|noun|a small thing that dies right after hello.
Introvert|sun|Irish Goodbye|i was here|briefly
Introvert|status|Out Of Words|out of words
Introvert|echo|Quiet|QUIET|doing it on purpose
Coffee|brutal|Coffee First|COFFEE|FIRST|QUESTIONS|NEVER
Coffee|editorial|Iced Always|Iced Coffee|IN ANY|WEATHER
Coffee|groovy|Oat Milk Opinions|oat milk|and opinions
Coffee|varsity|Espresso Team|DOUBLE SHOT|JOG?|I MEANT LATTE
Coffee|badge|Second Cup|SECOND CUP SOCIETY|No. 2|THE FIRST WAS PRACTICE
Coffee|checklist|Morning Order|MORNING|coffee|more coffee|personality
Coffee|dictionary|Pre Coffee|pre-coffee|adjective|awake in body only.
Coffee|sun|Treat Myself|little treat|big feelings
Coffee|status|Brewing|still brewing
Coffee|echo|Latte|LATTE|is a love language
Snacks|brutal|Fries Loyalty|I AM HERE|FOR THE|FRIES
Snacks|editorial|Girl Dinner|Dinner|IS CHEESE AND|CRACKERS
Snacks|groovy|Snack Friend|snacks|before facts
Snacks|varsity|Snack Squad|OFFICIAL|SNACK|INSPECTOR
Snacks|badge|Pickle Fan|PICKLE APPRECIATION DEPT.|YUM|EXTRA ON THE SIDE
Snacks|checklist|Grocery Run|GROCERIES|vegetables|good intentions|cookies
Snacks|dictionary|Second Dinner|second dinner|noun|a meal that does not count if eaten standing up.
Snacks|sun|Peach Season|peach season|sticky hands
Snacks|echo|Cheese|CHEESE|my whole personality
Overthinking|brutal|Read Into It|I READ|INTO|EVERYTHING
Overthinking|editorial|Rehearsed|I Rehearsed|THIS CONVERSATION|TWICE
Overthinking|groovy|Its Fine|it's fine|probably
Overthinking|badge|What If|DEPARTMENT OF WHAT IF|HMM|OPEN ALL NIGHT
Overthinking|checklist|Before Sleep|3 A.M.|replay 2014|plan a speech|sleep
Overthinking|dictionary|Double Text|double text|noun|an act of bravery followed by deep regret.
Overthinking|sun|Breathe|breathe out|it was one email
Overthinking|status|Spiraling Politely|spiraling politely
Overthinking|echo|Maybe|MAYBE|let me think about it forever
Pets|brutal|Dog First|SORRY|I ONLY CAME|TO SEE|THE DOG
Pets|editorial|Cat Staff|Employed|FULL TIME BY|MY CAT
Pets|groovy|Dog Walks|walk club|for two
Pets|varsity|Cat Team|HEAD COACH|MEOW|NOBODY LISTENS
Pets|badge|Treat Dealer|LICENSED TREAT DEALER|SIT.|GOOD HUMAN
Pets|checklist|Dog Mom Day|TODAY|walk dog|feed dog|tell dog everything
Pets|dictionary|Zoomies|zoomies|noun|sudden joy at full speed, usually indoors.
Pets|sun|Golden Hour Walk|good boy|golden hour
Pets|status|Covered In Fur|covered in fur
Pets|echo|Meow|MEOW|translation: now
Fitness|brutal|Leg Day Later|LEG DAY|IS A|STRONG|MAYBE
Fitness|editorial|Hot Girl Stroll|A Gentle|LITTLE|STROLL
Fitness|groovy|Pilates Maybe|stretching|the truth
Fitness|varsity|Rest Day Team|UNIVERSITY OF|REST|DAY EVERY DAY
Fitness|badge|Walking Club|SLOW RUNNING CLUB|0.5K|WE FINISHED
Fitness|checklist|Gym Plan|GYM|buy outfit|take photo|work out
Fitness|dictionary|Cardio|cardio|noun|running to the door when the food arrives.
Fitness|sun|Outside Time|touching sky|brb
Fitness|status|Sore From Stairs|sore from stairs
Adulting|brutal|Adult Ish|I WOULD LIKE|TO SPEAK|TO AN ADULT|ABOVE ME
Adulting|editorial|Tax Season|Romanticizing|MY|LAUNDRY
Adulting|groovy|Plant Parent|plant parent|on probation
Adulting|varsity|Bills Team|MEMBER OF THE|BILLS|PAID LATE LEAGUE
Adulting|badge|New Sponge|HOMEOWNER OF FEELINGS|WOW|A NEW SPONGE
Adulting|checklist|Life Admin|LIFE ADMIN|make list|admire list|ignore list
Adulting|dictionary|Errand|errand|noun|a tiny quest that eats the whole day.
Adulting|status|Doing My Best|doing my best
Adulting|echo|Budget|BUDGET|i have never met her
Weekend|brutal|No Plans|NO PLANS|NO PANTS|NO PROBLEM
Weekend|editorial|Weekend Edition|The Weekend|EDITION OF|ME
Weekend|groovy|Friday Feeling|friday|on my mind
Weekend|varsity|Saturday Team|SATURDAY|OFF|DUTY CLUB
Weekend|badge|Sunday Scaries|SUNDAY SCARIES SUPPORT|SOS|MONDAY IS A RUMOR
Weekend|sun|Lake Days|lake days|wet hair
Weekend|status|Unreachable|unreachable
Weekend|echo|Brunch|BRUNCH|then a lie down
Weekend|checklist|Weekend Plan|WEEKEND|sleep in|brunch|nothing else
"""
SHIRTS = {"navy": "#1D2A38", "black": "#1E1E1E", "forest": "#2F4A3C", "maroon": "#8C2F39", "natural": "#F4EDE0"}
INKS = {"navy": [("#F4EDE0", "#F2B134"), ("#F2B134", "#F4EDE0"), ("#F4EDE0", "#F28FAD")],
        "black": [("#F4EDE0", "#F28FAD"), ("#F28FAD", "#F2B134"), ("#F4EDE0", "#7FD1C4")],
        "forest": [("#F4EDE0", "#F2B134"), ("#F2B134", "#F4EDE0")],
        "maroon": [("#F4EDE0", "#F2B134"), ("#F4EDE0", "#F7B9C8")],
        "natural": [("#1E1E1E", "#D94F30"), ("#2B59C3", "#D94F30"), ("#2F4A3C", "#C86B1F"), ("#8C2F39", "#1D2A38")]}


def designs():
    out = []
    names = list(SHIRTS)
    for n, line in enumerate(RAW.strip().splitlines()):
        cat, style, title, *parts = line.split("|")
        shirt = names[(n * 2 + n // 5) % 5]
        ink, accent = INKS[shirt][n % len(INKS[shirt])]
        out.append({"slug": title.lower().replace(" ", "-"), "title": title, "category": cat, "style": style,
                    "parts": parts, "shirt": shirt, "ink": ink, "accent": accent})
    return out
