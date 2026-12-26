class ControlService : AccessibilityService() {

    companion object {
        var instance: ControlService? = null
    }

    override fun onServiceConnected() { instance = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    override fun onDestroy() { instance = null; super.onDestroy() }

    // x and y are 0.0 to 1.0, relative to the screen size.
    fun tap(x: Float, y: Float) {
        val p = toPixels(x, y)
        val path = Path().apply { moveTo(p.x, p.y) }
        dispatch(path, 50)
    }

    fun swipe(x1: Float, y1: Float, x2: Float, y2: Float, durationMs: Long) {
        val a = toPixels(x1, y1)
        val b = toPixels(x2, y2)
        val path = Path().apply { moveTo(a.x, a.y); lineTo(b.x, b.y) }
        dispatch(path, durationMs)
    }

    fun back() = performGlobalAction(GLOBAL_ACTION_BACK)
    fun home() = performGlobalAction(GLOBAL_ACTION_HOME)
    fun recents() = performGlobalAction(GLOBAL_ACTION_RECENTS)

    private fun dispatch(path: Path, duration: Long) {
        val stroke = GestureDescription.StrokeDescription(path, 0, duration)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        dispatchGesture(gesture, null, null)
    }

    private fun toPixels(x: Float, y: Float): PointF {
        val m = resources.displayMetrics
        return PointF(x * m.widthPixels, y * m.heightPixels)
    }
}