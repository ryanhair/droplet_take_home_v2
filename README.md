# Intersection

I chose to build the simulated intersection.

In this case, I decided to use the Browser's canvas API, as I hadn't gotten the chance to work with it much. For most apps, I use a stack like Vite, React, Vitest, etc, but for this I thought I would keep it very simple and build most things from scratch. To be fair, many parts were written by AI, but I kept specific pieces for me to own completely.

## Running the app

Simply run `npm run start`

## How I built this

**NOTE: Transcripts are under `conversation`. I summarized the conversations under `conversations/summary.md`.**

I decided I'd have Claude write a canvas traffic intersection, set at a ~30 degree angle from above, giving a sense of perspective a little offset from directly above. I wanted it to feel more real-life, so I decided to render lights facing the direction of the cars approach, like real-life, but give indications to the viewer of what the light actually is by having a small bulb sit at the top of each light on the bar. This was all built without much architectural planning, with the plan to get roads and traffic lights built, with an API to toggle each traffic light individually. I specifically stated that I wanted an intersection with an API to control each individual light.

I decided that I would personally write the traffic controller to manage the traffic lights. I had Claude build cars and movement, but stepped that back, and had it just build the car renderer. I decided I'd work on car updates myself, along with the controller.

After spending too much time on car logic, I decided to commit what I had and have Claude finish the rest. I got movement through the straight lanes, as well as cars pretty well slowing down and stopping when approaching the car ahead of them, or an intersection. If you want to see that, you can view commit 42dcf27.

I researched different ways to handle the traffic light controller, and started with a state machine, but realized that trying to represent different real-world situations would cause a combinatorial explosion in possible states. For example, to represent the state with a flat state machine, I would have to model each combination of direction + light color, like north-south left turn green, north-south left turn yellow, north-south straight green, etc. Add in more states like disabling the intersection, or eventual emergency handling, and it would be absolutely crazy.

I decided to research different ways to handle this, and settled on a behavior tree. It took me a bit to understand them, but it made it significantly cleaner to represent state and transitions.

Adding a toggle between flashing yellow and normal behavior was easy to do with a behavior tree, though I did have AI remove the external flashing behavior so I could handle toggling between yellow and off in the behavior tree. Note that I _didn't_ implement car movement through flashing yellow, it's just treated as a complete stop, as I didn't have any more time.

I decided to stop at that point. There are still obviously missing pieces: there are a bunch more different traffic light states I could handle, and there are broken parts to the simulation, such as cars that are going to move into the left turn lane driving through other cars until they turn (they act like they have their own lane that happens to intersect in physical space with the left straight lane), but I decided I had to stop adding features at some point. Cars don't come into the view perfectly cleanly, and cars overlap at the borders because they get spawned on a timer regardless if traffic has built up.

If I put more time into it, I would have fixed the above issues, as well as adding controls to the UI to alllow the user to affect how traffic flow from each side (spawn rate per side), car speed controls, etc.
