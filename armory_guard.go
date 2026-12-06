package main

import (
	"context"
	"errors"
	"time"
)

// The Armory runs on the Marasi service, so only the frontend knows which
// runs are active: it gathers them from every template's runs. It reports
// how many with SetActiveArmoryRunCount, as it reports unsaved Launchpad
// drafts, so quitting or switching the project can warn first. Once the
// researcher goes ahead, Go asks the frontend to cancel them with
// cancelArmoryRunsEvent and waits for ArmoryRunsCancelled.

// cancelArmoryRunsEvent asks the frontend to cancel every active Armory run
// and answer with ArmoryRunsCancelled once none is running.
const cancelArmoryRunsEvent = "armory-cancel-runs"

// defaultArmoryCancelTimeout bounds the wait for the frontend's answer. The
// frontend gives the runs 5 seconds to stop, so this leaves it time to say so.
const defaultArmoryCancelTimeout = 10 * time.Second

// SetActiveArmoryRunCount records how many Armory runs the calling window
// shows as active on the service. The frontend calls it whenever that
// number changes.
func (a *App) SetActiveArmoryRunCount(ctx context.Context, count int) {
	a.work.report(callingWindow(ctx), func(work *windowWork) { work.armoryRuns = count })
}

// ArmoryRunsCancelled is the frontend's answer to cancelArmoryRunsEvent
// from the calling window: problem is "" when no run is active there any
// longer, else why not. An answer nobody waits for is dropped.
func (a *App) ArmoryRunsCancelled(ctx context.Context, problem string) {
	id := callingWindow(ctx)
	a.armoryCancelMu.Lock()
	reply := a.armoryCancelReply[id]
	delete(a.armoryCancelReply, id)
	a.armoryCancelMu.Unlock()
	if reply != nil {
		reply <- problem
	}
}

// cancelArmoryRuns asks each window in windows to cancel its active Armory
// runs, sending the event to that window alone, and waits for every
// window's answer. It reports whether the runs stopped.
func (a *App) cancelArmoryRuns(windows []uint) (bool, error) {
	if len(windows) == 0 {
		return true, nil
	}
	replies := map[uint]chan string{}
	a.armoryCancelMu.Lock()
	if a.armoryCancelReply == nil {
		a.armoryCancelReply = map[uint]chan string{}
	}
	for _, id := range windows {
		replies[id] = make(chan string, 1)
		a.armoryCancelReply[id] = replies[id]
	}
	a.armoryCancelMu.Unlock()
	defer func() {
		a.armoryCancelMu.Lock()
		for id, reply := range replies {
			if a.armoryCancelReply[id] == reply {
				delete(a.armoryCancelReply, id)
			}
		}
		a.armoryCancelMu.Unlock()
	}()

	for _, id := range windows {
		a.sendTo(id, cancelArmoryRunsEvent)
	}
	timeout := a.armoryCancelTimeout
	if timeout <= 0 {
		timeout = defaultArmoryCancelTimeout
	}
	deadline := time.After(timeout)
	for _, id := range windows {
		select {
		case problem := <-replies[id]:
			if problem != "" {
				return false, errors.New(problem)
			}
		case <-deadline:
			return false, errors.New("timed out cancelling active Armory runs")
		}
	}
	return true, nil
}
