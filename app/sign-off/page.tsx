// Where an invitation's URL points. A wallet reads the invitation from the URL and never loads this page; it is for
// someone who scanned the code with their camera instead.
export default function SignOff() {
  return (
    <div className="auth-box">
      <h1>Open this in your wallet</h1>
      <p>This code asks your wallet to sign off on a video. Open your wallet app and scan the code with it.</p>
      <p className="muted small">On this device, copy the page&apos;s address and paste it into the wallet.</p>
    </div>
  )
}
