package main

import (
	"os"
	"os/exec"
	"strconv"
	"testing"
	"time"
)

// TestRelaunchHelperProcess is the old copy of Marasi in the relaunch
// tests: it runs only when started by them, and exits after a short while.
func TestRelaunchHelperProcess(t *testing.T) {
	if os.Getenv("MARASI_RELAUNCH_HELPER") != "1" {
		t.Skip("started only by the relaunch tests")
	}
	time.Sleep(300 * time.Millisecond)
	os.Exit(0)
}

func TestARelaunchWaitsForThePreviousCopyToExit(t *testing.T) {
	old := exec.Command(os.Args[0], "-test.run=^TestRelaunchHelperProcess$")
	old.Env = append(os.Environ(), "MARASI_RELAUNCH_HELPER=1", "GORACE=atexit_sleep_ms=0")
	if err := old.Start(); err != nil {
		t.Fatal(err)
	}
	started := time.Now()
	exited := make(chan struct{})
	go func() {
		_ = old.Wait()
		close(exited)
	}()

	waitForPreviousCopy(relaunchArgsFor(old.Process.Pid), 10*time.Second)

	// The old copy runs for at least 300ms after it started.
	if waited := time.Since(started); waited < 250*time.Millisecond {
		t.Fatalf("wanted the relaunch to wait for the previous copy, returned after %v", waited)
	}
	select {
	case <-exited:
	case <-time.After(2 * time.Second):
		t.Fatal("wanted the previous copy gone once the wait returned")
	}
}

func TestALaunchThatIsNoRelaunchDoesNotWait(t *testing.T) {
	start := time.Now()

	waitForPreviousCopy([]string{"--some-other-flag"}, 10*time.Second)

	if waited := time.Since(start); waited > time.Second {
		t.Fatalf("wanted no wait, waited %v", waited)
	}
}

func TestARelaunchStopsWaitingAfterTheTimeout(t *testing.T) {
	start := time.Now()

	// This process is still running, so it never exits during the wait.
	waitForPreviousCopy(relaunchArgsFor(os.Getpid()), 200*time.Millisecond)

	if waited := time.Since(start); waited > 5*time.Second {
		t.Fatalf("wanted the wait to give up after its timeout, waited %v", waited)
	}
}

func TestRelaunchArgsNameThePreviousCopy(t *testing.T) {
	args := relaunchArgsFor(4242)
	if len(args) != 1 || args[0] != "--relaunch-after="+strconv.Itoa(4242) {
		t.Fatalf("got %q", args)
	}
}
